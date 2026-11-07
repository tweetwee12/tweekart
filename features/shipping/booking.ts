import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { cancelShipment, createShipment, getCourierRates, isEkartConfigured } from "@/lib/ekart";
import { isValidPincode } from "@/lib/pincode";
import { deriveShipmentSize } from "@/lib/shipment-size";
import { buildEkartShipment, channelOrderId } from "@/lib/shipment-booking";
import { normalizeIndianPhone } from "@/lib/phone";
import { ensureWarehousePickup, resolveShipFrom } from "./warehouses";
import { getConsignment, parcelMoney, type Consignment } from "./consignments";
import { recordAppEvent } from "./tracking";
import { getLineGstRates, parcelGst } from "@/features/orders/gst-rates";
import { getParcelDocuments } from "@/features/orders/documents";
import { EWAY_BILL_THRESHOLD, ewayBillRequired } from "@/lib/gst-invoice";
import { rupees } from "@/lib/format";

/**
 * Booking one seller's parcel with Ekart, from that seller's own pickup
 * address (migrations 064/065/068).
 *
 * One Ekart call creates the shipment, assigns the delivery partner and
 * schedules the pickup; it returns the Ekart tracking id. The label is fetched
 * from Ekart when it is opened (/api/shipments/[id]/label), not stored.
 *
 * The (order, seller) slot is claimed BEFORE calling Ekart, so a double click
 * cannot book two couriers; a claim whose request died is retired and the next
 * attempt books under a new order number, so it cannot collide with a shipment
 * the dead request may have created.
 *
 * Service-role client: callers have passed requireSeller() (and the ownership
 * check below) or requireAdmin(); order_shipments grants no client role access.
 */

export type ShipmentStatus = "creating" | "created" | "awb_assigned" | "pickup_scheduled" | "cancelled";

export type OrderShipment = {
  id: string;
  order_id: string;
  seller_id: string;
  provider: "ekart" | "shiprocket";
  status: ShipmentStatus;
  attempt: number;
  channel_order_id: string;
  pickup_location: string;
  payment_mode: "COD" | "Prepaid";
  collectable_amount: number;
  /** Ekart tracking id. */
  awb_code: string | null;
  /** The delivery partner Ekart chose ("vendor"), e.g. "EKART". */
  courier_name: string | null;
  vendor_waybill: string | null;
  pickup_scheduled_date: string | null;
  /** Where the label PDF is served from (our route, proxied from Ekart). */
  label_url: string | null;
  last_error: string | null;
  /** The courier rate quoted when the booking was made, whole rupees (067). */
  quoted_rate: number | null;
  /** Ekart's last tracking status, e.g. "In Transit". */
  tracking_status: string | null;
  tracking_updated_at: string | null;
  etd: string | null;
  created_at: string;
  updated_at: string;
};

const COLUMNS =
  "id, order_id, seller_id, provider, status, attempt, channel_order_id, pickup_location, payment_mode, collectable_amount, awb_code, courier_name, vendor_waybill, pickup_scheduled_date, label_url, last_error, quoted_rate, tracking_status, tracking_updated_at, etd, created_at, updated_at";

/** Parcel statuses a seller may book from: confirmed, and packed. */
export const BOOKABLE_STATUSES = ["confirmed", "packed"] as const;

/** A 'creating' claim older than this belongs to a request that died. */
const STALE_CLAIM_MS = 2 * 60 * 1000;

export type BookingFailure =
  | "not_configured"
  | "not_your_order"
  | "not_bookable"
  | "in_progress"
  | "package_not_stated"
  | "no_pickup_address"
  | "no_delivery_address"
  | "no_seller_alternate_phone"
  | "not_serviceable"
  | "rejected"
  | "unreachable"
  | "not_found"
  | "eway_bill_required";

export type BookingResult =
  | { ok: true; shipment: OrderShipment }
  | {
      ok: false;
      reason: BookingFailure;
      message: string;
      shipment?: OrderShipment | null;
      /** The failure is already kept on an order_shipments row (Ekart refused a claimed booking). */
      recorded?: boolean;
    };

function fail(reason: BookingFailure, message: string, shipment?: OrderShipment | null): BookingResult {
  return { ok: false, reason, message, shipment };
}

/** The live (not cancelled) booking for this seller on this order, if any. */
export async function getLiveShipment(orderId: string, sellerId: string): Promise<OrderShipment | null> {
  const { data } = await supabaseAdmin()
    .from("order_shipments")
    .select(COLUMNS)
    .eq("order_id", orderId)
    .eq("seller_id", sellerId)
    .neq("status", "cancelled")
    .maybeSingle();
  return (data as OrderShipment | null) ?? null;
}

/** Every live booking on an order — the admin and customer views. */
export async function listLiveShipments(orderId: string): Promise<OrderShipment[]> {
  const { data } = await supabaseAdmin()
    .from("order_shipments")
    .select(COLUMNS)
    .eq("order_id", orderId)
    .neq("status", "cancelled");
  return (data as OrderShipment[] | null) ?? [];
}

/**
 * An order's retired booking attempts, newest first — the admin order page.
 * A refusal from Ekart retires its claim as `cancelled` with Ekart's reason in
 * `last_error`; without this, that reason was visible nowhere.
 */
export async function listPastShipments(orderId: string): Promise<OrderShipment[]> {
  const { data } = await supabaseAdmin()
    .from("order_shipments")
    .select(COLUMNS)
    .eq("order_id", orderId)
    .eq("status", "cancelled")
    .order("created_at", { ascending: false });
  return (data as OrderShipment[] | null) ?? [];
}

/** One booking by id — for the label route, which checks who may see it. */
export async function getShipment(id: string): Promise<OrderShipment | null> {
  const { data } = await supabaseAdmin().from("order_shipments").select(COLUMNS).eq("id", id).maybeSingle();
  return (data as OrderShipment | null) ?? null;
}

/**
 * Book, and keep a record of any refusal (migration 088). Ekart's own refusals
 * already live on the retired order_shipments row; this covers the ones our
 * checks stop before a booking is claimed, which otherwise left no trace for
 * an admin wondering why a parcel has not moved. "Already in progress" is not
 * a failure and is not logged.
 */
export async function bookSellerShipment(
  orderId: string,
  sellerId: string,
  actorId: string,
  opts: { ewayBillNo?: string | null; warehouseId?: string | null } = {}
): Promise<BookingResult> {
  const result = await attemptBooking(orderId, sellerId, actorId, opts.ewayBillNo ?? null, opts.warehouseId ?? null);
  if (!result.ok && !result.recorded && result.reason !== "in_progress" && result.reason !== "not_your_order") {
    // Best effort: a failed log write must never change what the seller is told.
    await supabaseAdmin()
      .from("shipment_booking_failures")
      .insert({ order_id: orderId, seller_id: sellerId, actor_id: actorId, reason: result.reason, message: result.message })
      .then(({ error }) => {
        if (error) console.error("booking_failure_log_failed", { order_id: orderId, error: error.message });
      });
  }
  return result;
}

/** An order's booking attempts stopped before a courier booking was claimed, newest first. */
export async function listBookingFailures(
  orderId: string
): Promise<Array<{ seller_id: string; reason: string; message: string; created_at: string }>> {
  const { data, error } = await supabaseAdmin()
    .from("shipment_booking_failures")
    .select("seller_id, reason, message, created_at")
    .eq("order_id", orderId)
    .order("created_at", { ascending: false });
  // Before migration 088 the table does not exist; that is "none recorded".
  if (error) return [];
  return (data as Array<{ seller_id: string; reason: string; message: string; created_at: string }>) ?? [];
}

async function attemptBooking(
  orderId: string,
  sellerId: string,
  actorId: string,
  ewayBillNo: string | null,
  warehouseId: string | null
): Promise<BookingResult> {
  if (!isEkartConfigured()) return fail("not_configured", "Courier booking is not set up yet. Contact support.");
  const sb = supabaseAdmin();

  const existing = await getLiveShipment(orderId, sellerId);
  if (existing && existing.status !== "creating") {
    // Already booked with Ekart: nothing left to do.
    return { ok: true, shipment: existing };
  }
  if (existing) {
    const age = Date.now() - new Date(existing.updated_at).getTime();
    if (age < STALE_CLAIM_MS) return fail("in_progress", "This booking is already in progress.", existing);
    await sb
      .from("order_shipments")
      .update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        last_error: "Abandoned before Ekart confirmed the shipment.",
        updated_at: new Date().toISOString()
      })
      .eq("id", existing.id)
      .eq("status", "creating");
  }

  const ctx = await loadParcel(orderId, sellerId);
  if (!ctx.ok) return ctx;

  // Where it leaves from (migration 109): the warehouse the seller picked, or
  // their main one. The main one IS the pickup address loadParcel read, so
  // only another warehouse changes the pincode, address and alias used below.
  const shipFrom = await resolveShipFrom(sellerId, warehouseId);
  if (!shipFrom.ok) return fail("no_pickup_address", shipFrom.message);
  const from = shipFrom.from;
  if (from && !from.is_default) {
    ctx.pickupPincode = from.pincode;
    ctx.seller = { ...ctx.seller, address: [from.line1, from.city, from.state, from.pincode].join(", "), state: from.state };
  }

  // The parcel's own invoice (migration 106), and an e-way bill when its goods
  // are worth over ₹50,000 (rule 138) — made out by the seller against that
  // invoice number, so it is asked for here, before anything is booked.
  const doc = (await getParcelDocuments(orderId, sellerId)).get(sellerId);
  const goodsValue = Math.max(0, ctx.money.items_total - ctx.money.discount);
  const ewbn = ewayBillNo ?? doc?.eway_bill_no ?? null;
  if (ewayBillRequired(goodsValue) && !ewbn) {
    return fail(
      "eway_bill_required",
      `This parcel is worth ${rupees(goodsValue)}. Goods over ${rupees(EWAY_BILL_THRESHOLD)} need an e-way bill: ` +
        `create one at ewaybillgst.gov.in${doc?.invoice_no ? ` against invoice ${doc.invoice_no}` : ""}, then enter its 12-digit number.`
    );
  }
  if (ewayBillNo && ewayBillNo !== doc?.eway_bill_no) {
    const { error: ewbErr } = await sb
      .from("order_consignments")
      .update({ eway_bill_no: ewayBillNo })
      .eq("order_id", orderId)
      .eq("seller_id", sellerId);
    if (ewbErr) return fail("unreachable", `Could not save the e-way bill number: ${ewbErr.message}`);
  }

  // Rate first: it proves Ekart serves the route before anything is created,
  // and records what the booking was expected to cost.
  const rates = await getCourierRates({
    pickupPincode: ctx.pickupPincode,
    deliveryPincode: ctx.deliveryPincode,
    weightKg: ctx.size.weight_kg,
    length_cm: ctx.size.length_cm,
    width_cm: ctx.size.width_cm,
    height_cm: ctx.size.height_cm,
    cod: ctx.paymentMode === "COD",
    codAmount: ctx.money.collectable,
    invoiceAmount: ctx.money.collectable
  });
  if (!rates.ok) {
    switch (rates.reason) {
      case "not_serviceable":
        return fail(
          "not_serviceable",
          from && !from.is_default
            ? `Ekart does not deliver from your "${from.label}" warehouse (${from.pincode}) to this address. Try another warehouse.`
            : "Ekart does not deliver between your pickup pincode and this address."
        );
      case "no_pickup_location":
        return fail("no_pickup_address", "Your account has no pickup pincode. Contact support to add one.");
      case "invalid_pincode":
        return fail("no_delivery_address", "The delivery address has no valid pincode.");
      case "not_configured":
        return fail("not_configured", "Courier booking is not set up yet. Contact support.");
      default:
        return fail("unreachable", "Ekart did not answer. Try again in a minute.");
    }
  }

  const pickup = await ensureWarehousePickup(sellerId, from);
  if (!pickup.ok) return fail(pickup.reason, pickup.message);

  const { count } = await sb
    .from("order_shipments")
    .select("id", { count: "exact", head: true })
    .eq("order_id", orderId)
    .eq("seller_id", sellerId);
  const attempt = (count ?? 0) + 1;
  const orderNumber = channelOrderId(ctx.orderNo, ctx.sellerCode, attempt);
  const quoted = Math.ceil(rates.quote.recommended.rate);

  const { data: claimed, error: claimErr } = await sb
    .from("order_shipments")
    .insert({
      order_id: orderId,
      seller_id: sellerId,
      provider: "ekart",
      attempt,
      status: "creating",
      channel_order_id: orderNumber,
      pickup_location: pickup.alias,
      payment_mode: ctx.paymentMode,
      collectable_amount: ctx.money.collectable,
      quoted_rate: quoted,
      weight_kg: ctx.size.weight_kg,
      length_cm: ctx.size.length_cm,
      width_cm: ctx.size.width_cm,
      height_cm: ctx.size.height_cm,
      booked_by: actorId
    })
    .select(COLUMNS)
    .single();
  if (claimErr || !claimed) {
    if (claimErr?.code === "23505") return fail("in_progress", "This booking is already in progress.");
    return fail("unreachable", claimErr?.message ?? "Could not start the booking.");
  }
  const row = claimed as OrderShipment;

  const created = await createShipment(
    buildEkartShipment({
      orderNumber,
      placedAt: ctx.placedAt,
      invoice: doc?.invoice_no && doc.invoice_date ? { number: doc.invoice_no, date: doc.invoice_date } : null,
      ewbn,
      paymentMode: ctx.paymentMode,
      money: ctx.money,
      seller: { ...ctx.seller, alias: pickup.alias },
      buyer: ctx.buyer,
      items: ctx.items,
      size: ctx.size
    })
  );
  if (!created.ok) {
    // Retire the claim rather than delete it: if Ekart did create the shipment
    // and only the reply was lost, the next attempt must use a new number.
    await sb
      .from("order_shipments")
      .update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        last_error: created.message,
        updated_at: new Date().toISOString()
      })
      .eq("id", row.id);
    return { ok: false, reason: created.reason, message: `Ekart did not accept the shipment: ${created.message}`, recorded: true };
  }

  const booked = await save(row.id, {
    status: "pickup_scheduled",
    awb_code: created.data.tracking_id,
    courier_name: created.data.vendor ?? "Ekart",
    vendor_waybill: created.data.wbn,
    label_url: `/api/shipments/${row.id}/label`,
    last_error: null
  });

  // The parcel waits for its courier: packed, whether or not the seller
  // pressed the button. On a parcel the seller ships free, the booking-time
  // rate replaces the checkout estimate on their payout (067).
  await Promise.all([
    sb
      .from("order_consignments")
      .update({ status: "packed" })
      .eq("order_id", orderId)
      .eq("seller_id", sellerId)
      .eq("status", "confirmed"),
    sb
      .from("order_consignments")
      .update({ seller_shipping_charge: quoted })
      .eq("order_id", orderId)
      .eq("seller_id", sellerId)
      .eq("seller_pays_shipping", true)
  ]);
  // Which warehouse it left from (109). Best effort: the booking already
  // stands, and the shipment row's pickup_location names the alias anyway.
  if (from?.id) {
    const { error: whErr } = await sb
      .from("order_consignments")
      .update({ warehouse_id: from.id })
      .eq("order_id", orderId)
      .eq("seller_id", sellerId);
    if (whErr) console.error("booking_warehouse_not_recorded", { order_id: orderId, error: whErr.message });
  }
  await recordAppEvent(
    { id: row.id, order_id: orderId, seller_id: sellerId },
    "Pickup booked",
    `Ready to ship — ${booked.courier_name ?? "Ekart"} will collect it from the seller.`
  );

  return { ok: true, shipment: booked };
}

async function save(id: string, patch: Partial<OrderShipment>): Promise<OrderShipment> {
  const { data, error } = await supabaseAdmin()
    .from("order_shipments")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select(COLUMNS)
    .single();
  if (error || !data) throw new Error(`order_shipment_save_failed: ${error?.message ?? "no row"}`);
  return data as OrderShipment;
}

// --- loading the parcel -------------------------------------------------------

type OrderRow = {
  id: string;
  order_no: string;
  user_id: string;
  status: string;
  payment_method: "razorpay" | "cod";
  payment_status: string;
  placed_at: string | null;
  created_at: string;
  address_snapshot: Record<string, string | null> | null;
};

type ItemRow = {
  id: string;
  seller_id: string | null;
  name: string;
  qty: number;
  line_total: number;
  product: {
    seller_id: string | null;
    hsn_code: string | null;
    package_length_cm: number | string | null;
    package_width_cm: number | string | null;
    package_height_cm: number | string | null;
    package_weight_kg: number | string | null;
    category: { name: string } | null;
  } | null;
};

type OrderState =
  | { ok: true; order: OrderRow; items: ItemRow[]; parcel: Consignment }
  | { ok: false; reason: BookingFailure; message: string };

/** The order, if this seller has a parcel on it and that parcel can be booked. */
async function loadOrderState(orderId: string, sellerId: string): Promise<OrderState> {
  const sb = supabaseAdmin();
  const [{ data: order }, { data: items }, parcel] = await Promise.all([
    sb
      .from("orders")
      .select("id, order_no, user_id, status, payment_method, payment_status, placed_at, created_at, address_snapshot")
      .eq("id", orderId)
      .maybeSingle(),
    sb
      .from("order_items")
      .select(
        "id, seller_id, name, qty, line_total, product:products(seller_id, hsn_code, package_length_cm, package_width_cm, package_height_cm, package_weight_kg, category:categories(name))"
      )
      .eq("order_id", orderId),
    getConsignment(orderId, sellerId)
  ]);
  if (!order) return { ok: false, reason: "not_found", message: "Order not found." };
  const rows = (items ?? []) as unknown as ItemRow[];
  if (!parcel || !rows.some(r => sellerOf(r) === sellerId)) {
    return { ok: false, reason: "not_your_order", message: "This order has nothing of yours to ship." };
  }

  const o = order as unknown as OrderRow;
  if (o.status === "pending_payment") {
    return { ok: false, reason: "not_bookable", message: "This order has not been paid for yet." };
  }
  if (o.status === "cancelled" || o.status === "rejected" || parcel.status === "cancelled") {
    return { ok: false, reason: "not_bookable", message: "This order is cancelled." };
  }
  // The seller's own parcel decides, not the order (067).
  if (!(BOOKABLE_STATUSES as readonly string[]).includes(parcel.status)) {
    const message =
      parcel.status === "placed" ? "Confirm the order before booking a pickup." : "This parcel has already shipped.";
    return { ok: false, reason: "not_bookable", message };
  }
  // A prepaid order must actually be paid before a courier carries it.
  if (o.payment_method === "razorpay" && o.payment_status !== "paid") {
    return { ok: false, reason: "not_bookable", message: "This order has not been paid for yet." };
  }
  return { ok: true, order: o, items: rows, parcel };
}

type ParcelContext =
  | {
      ok: true;
      orderNo: string;
      sellerCode: string;
      placedAt: string;
      paymentMode: "COD" | "Prepaid";
      pickupPincode: string | undefined;
      deliveryPincode: string;
      money: { items_total: number; delivery_fee: number; discount: number; collectable: number; goods_tax: number };
      size: { weight_kg: number; length_cm: number; width_cm: number; height_cm: number };
      seller: { name: string; gstin: string | null; address: string; state: string | null };
      buyer: { name: string; phone: string; alternate_phone: string; line1: string; line2: string | null; city: string; state: string; pincode: string };
      items: Array<{ name: string; qty: number; hsn: string | null; category: string | null }>;
    }
  | { ok: false; reason: BookingFailure; message: string };

async function loadParcel(orderId: string, sellerId: string): Promise<ParcelContext> {
  const state = await loadOrderState(orderId, sellerId);
  if (!state.ok) return state;
  const { order, items } = state;
  const sb = supabaseAdmin();

  const mine = items.filter(r => sellerOf(r) === sellerId);
  // This parcel's items, its share of the discount and its own delivery
  // charge — the same figures its shipping label prints.
  const parcelMoneyRow = (await parcelMoney([orderId], sellerId)).get(orderId);
  if (!parcelMoneyRow) return { ok: false, reason: "not_your_order", message: "This order has nothing of yours to ship." };
  // The GST inside this parcel's goods, each line at its own rate (migration
  // 103) — what Ekart's shipment carries for the e-way bill.
  const goods_tax = parcelGst(mine, await getLineGstRates(mine.map(r => r.id)), parcelMoneyRow.discount);
  const money = { ...parcelMoneyRow, goods_tax };

  const size = deriveShipmentSize(
    mine.map(r => ({
      name: r.name,
      qty: r.qty,
      package_length_cm: num(r.product?.package_length_cm),
      package_width_cm: num(r.product?.package_width_cm),
      package_height_cm: num(r.product?.package_height_cm),
      package_weight_kg: num(r.product?.package_weight_kg)
    }))
  );
  if (!size.ok) {
    const named = size.missing.slice(0, 3).join(", ") || "your items";
    return { ok: false, reason: "package_not_stated", message: `Set the package size and weight on ${named} before booking.` };
  }

  const addr = order.address_snapshot ?? {};
  const deliveryPin = String(addr.pincode ?? "").trim();
  const phone = normalizeIndianPhone(addr.phone)?.replace(/^\+91/, "");
  if (!isValidPincode(deliveryPin) || !addr.line1 || !addr.city || !addr.state || !addr.name) {
    return { ok: false, reason: "no_delivery_address", message: "The delivery address on this order is incomplete." };
  }
  if (!phone) {
    return { ok: false, reason: "no_delivery_address", message: "The delivery phone number is not a valid mobile number. Contact support." };
  }

  const [{ data: seller }, { data: app }, { data: verified }, { data: saved }] = await Promise.all([
    sb
      .from("sellers")
      .select("seller_code, business_name, gst_number, pickup_pincode, pickup_line1, pickup_city, pickup_state, contact_phone, alternate_phone")
      .eq("user_id", sellerId)
      .maybeSingle(),
    sb
      .from("seller_applications")
      .select("gst_number, contact_phone, alternate_phone")
      .eq("user_id", sellerId)
      .eq("status", "approved")
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // The customer's other numbers, for Ekart's alternate phone (below).
    order.user_id
      ? sb.from("verified_phones").select("phone").eq("user_id", order.user_id)
      : Promise.resolve({ data: [] as Array<{ phone: string }> }),
    order.user_id
      ? sb.from("addresses").select("phone, alternate_phone").eq("user_id", order.user_id)
      : Promise.resolve({ data: [] as Array<{ phone: string; alternate_phone: string | null }> })
  ]);
  const s = seller as {
    seller_code: string | null;
    business_name: string;
    gst_number: string | null;
    pickup_pincode: string | null;
    pickup_line1: string | null;
    pickup_city: string | null;
    pickup_state: string | null;
    contact_phone: string | null;
    alternate_phone: string | null;
  } | null;
  const a = app as { gst_number: string | null; contact_phone: string | null; alternate_phone: string | null } | null;

  // Every seller must give a second number before shipping (migration 090).
  const sellerAlternate = s?.alternate_phone ?? a?.alternate_phone ?? null;
  if (!normalizeIndianPhone(sellerAlternate)) {
    return {
      ok: false,
      reason: "no_seller_alternate_phone",
      message: "Add an alternate phone number in your seller profile before shipping."
    };
  }

  // Ekart requires an alternate phone for the consignee and refuses one equal
  // to the delivery phone ("Phone and Alternate Phone cannot be same") — which
  // is what sending the delivery phone twice did to every booking. First
  // choice is the alternate the customer gave with this address (090); orders
  // placed before that fall back to another number of the customer's own,
  // then the seller's, so the rider reaches someone who knows the parcel.
  const alternatePhone = [
    addr.alternate_phone,
    ...((verified ?? []) as Array<{ phone: string | null }>).map(r => r.phone),
    // Includes an alternate the customer added to a saved address after ordering.
    ...((saved ?? []) as Array<{ phone: string | null; alternate_phone: string | null }>).flatMap(r => [r.alternate_phone, r.phone]),
    sellerAlternate,
    s?.contact_phone,
    a?.contact_phone
  ]
    .map(p => normalizeIndianPhone(p)?.replace(/^\+91/, ""))
    .find((p): p is string => !!p && p !== phone);
  if (!alternatePhone) {
    return {
      ok: false,
      reason: "no_delivery_address",
      message:
        "Ekart needs a second phone number that differs from the customer's, and your alternate phone is the same as the customer's. Change your alternate phone in Account, or contact support."
    };
  }

  return {
    ok: true,
    orderNo: order.order_no,
    sellerCode: s?.seller_code || sellerId.slice(0, 8),
    placedAt: order.placed_at ?? order.created_at,
    paymentMode: order.payment_method === "cod" ? "COD" : "Prepaid",
    pickupPincode: s?.pickup_pincode ?? undefined,
    deliveryPincode: deliveryPin,
    money,
    size: {
      weight_kg: size.size.weight_kg,
      length_cm: size.size.length_cm,
      width_cm: size.size.width_cm,
      height_cm: size.size.height_cm
    },
    seller: {
      name: s?.business_name || "Seller",
      // Live GSTIN first (migration 061), the approved application otherwise.
      gstin: s?.gst_number ?? a?.gst_number ?? null,
      address: [s?.pickup_line1, s?.pickup_city, s?.pickup_state, s?.pickup_pincode].filter(Boolean).join(", "),
      state: s?.pickup_state ?? null
    },
    buyer: {
      name: String(addr.name).trim(),
      phone,
      alternate_phone: alternatePhone,
      line1: String(addr.line1).trim(),
      line2: addr.line2 ? String(addr.line2).trim() : null,
      city: String(addr.city).trim(),
      state: String(addr.state).trim(),
      pincode: deliveryPin
    },
    items: mine.map(r => ({
      name: r.name,
      qty: r.qty,
      hsn: r.product?.hsn_code && /^\d+$/.test(r.product.hsn_code) ? r.product.hsn_code : null,
      category: r.product?.category?.name ?? null
    }))
  };
}

/** Lines written before migration 057 carry no seller_id; the product still knows. */
function sellerOf(r: ItemRow): string | null {
  return r.seller_id ?? r.product?.seller_id ?? null;
}

function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// --- cancelling -------------------------------------------------------------

export type CancelResult = { ok: true } | { ok: false; reason: BookingFailure | "not_cancellable"; message: string };

/** Cancel one seller's booking, before the courier has collected it. */
export async function cancelSellerShipment(orderId: string, sellerId: string): Promise<CancelResult> {
  const row = await getLiveShipment(orderId, sellerId);
  if (!row) return { ok: false, reason: "not_found", message: "There is no booking to cancel." };

  // This seller's parcel, not the order: the order says "placed" until every
  // parcel has moved, long after this one may have been collected.
  const parcel = await getConsignment(orderId, sellerId);
  if (parcel?.status === "shipped" || parcel?.status === "delivered") {
    return {
      ok: false,
      reason: "not_cancellable",
      message: "The courier has already collected this parcel. Contact support to stop it."
    };
  }
  const res = await cancelRow(row);
  if (res.ok) {
    // "Packed" means "booked" (the booking sets it): with the booking gone the
    // parcel is back to ready-to-ship, so the seller can book again.
    await supabaseAdmin()
      .from("order_consignments")
      .update({ status: "confirmed" })
      .eq("order_id", orderId)
      .eq("seller_id", sellerId)
      .eq("status", "packed");
    await recordAppEvent(row, "Pickup cancelled", "The seller cancelled this courier booking before pickup.");
  }
  return res;
}

async function cancelRow(row: OrderShipment): Promise<CancelResult> {
  if (row.status === "creating") {
    const age = Date.now() - new Date(row.updated_at).getTime();
    if (age < STALE_CLAIM_MS) {
      return { ok: false, reason: "in_progress", message: "This booking is still in progress. Try again in a minute." };
    }
  }
  if (row.awb_code && row.provider === "ekart") {
    const res = await cancelShipment(row.awb_code);
    if (!res.ok) {
      await save(row.id, { last_error: `Cancel failed: ${res.message}` });
      return { ok: false, reason: res.reason, message: res.message };
    }
  }
  const now = new Date().toISOString();
  await supabaseAdmin().from("order_shipments").update({ status: "cancelled", cancelled_at: now, updated_at: now }).eq("id", row.id);
  return { ok: true };
}

/**
 * Cancel every live booking on an order — run when the order itself is
 * cancelled, so no courier turns up for a parcel nobody will hand over.
 * Returns the bookings Ekart refused to cancel, for someone to chase.
 */
export async function cancelOrderShipments(orderId: string): Promise<Array<{ seller_id: string; message: string }>> {
  const failures: Array<{ seller_id: string; message: string }> = [];
  for (const row of await listLiveShipments(orderId)) {
    const res = await cancelRow(row);
    if (!res.ok) failures.push({ seller_id: row.seller_id, message: res.message });
  }
  return failures;
}
