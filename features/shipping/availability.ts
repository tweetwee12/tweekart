import "server-only";
import { supabasePublic } from "@/lib/supabase/public";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getCourierRates, pincodeServiceability, type RateResult } from "@/lib/ekart";
import { isValidPincode } from "@/lib/pincode";
import { COD_MAX, FLAT_DELIVERY_FEE, MAX_PARCEL_DELIVERY_FEE } from "@/lib/pricing";
import { deriveShipmentSize } from "@/lib/shipment-size";
import { ownStateRefusalForPincode } from "@/features/seller/supply-scope";

/**
 * "Can I get THIS product, to THIS pincode?" — the question the PDP box asks.
 *
 * The generic check this replaces quoted a nominal 0.5 kg parcel for every
 * product, so it answered a question nobody asked: whether a hypothetical small
 * box reaches that pincode. A 25 kg washing machine and a phone case are not
 * equally deliverable to a remote pincode, and quoting the phone case for both
 * promises a delivery that then cannot be made.
 *
 * Using the product's real package (migration 056) makes the answer true for
 * the thing actually in the cart: its weight, its box, its COD eligibility.
 */

export type ProductAvailability = {
  serviceable: boolean;
  pincode: string;
  eta_days: number | null;
  /** COD offered here, for this product, at this price. */
  cod_available: boolean;
  /**
   * What the customer pays to have this item delivered on its own: the
   * courier's prepaid rate for this route and box (migration 067), 0 when the
   * seller ships it free, the flat fallback when no rate can be had. COD and
   * other items from the same seller can change it at checkout.
   */
  delivery_fee: number;
  /**
   * What delivery costs if paid by cash on delivery — Ekart adds its cash fee
   * (2%, ₹30 minimum). Equal to delivery_fee for flat and seller-paid delivery;
   * null when COD is not offered here, or its rate could not be had.
   */
  delivery_fee_cod?: number | null;
  /**
   * Where `delivery_fee` comes from, as checkout will price it: Ekart's rate
   * (COD adds Ekart's cash fee), the flat fallback (same with COD), or the seller.
   */
  fee_basis?: "courier" | "flat" | "seller";
  in_stock: boolean;
  reason?:
    | "invalid_pincode"
    | "not_configured"
    | "lookup_failed"
    | "not_serviceable"
    | "product_not_found"
    | "package_not_stated"
    | "no_pickup_location"
    // The seller may sell only within their own state (no GSTIN, or composition;
    // migration 102) and this pincode is in another one.
    | "own_state_only";
  /** With own_state_only: the state the seller may deliver within. */
  seller_state?: string | null;
};

const NOT_AVAILABLE = (pincode: string, reason: ProductAvailability["reason"]): ProductAvailability => ({
  serviceable: false,
  pincode,
  eta_days: null,
  cod_available: false,
  delivery_fee: 0,
  in_stock: false,
  reason
});

export async function checkProductAvailability(slug: string, pincode: string): Promise<ProductAvailability> {
  const pin = pincode.trim();

  // The buyer typing six digits wrong is checked FIRST — before anything about
  // our data. It is the one failure here they can actually fix, and reporting a
  // missing package size to someone who mistyped their pincode sends them
  // looking for a problem that is not theirs. (The admin quote orders these the
  // other way round, and for the mirror-image reason.)
  if (!isValidPincode(pin)) return NOT_AVAILABLE(pin, "invalid_pincode");

  // Cookieless client: this runs from a storefront route that must stay
  // cacheable — see "Storefront must stay statically cached" in CLAUDE.md.
  const sb = supabasePublic();
  const { data } = await sb
    .from("products")
    .select(
      "id, seller_id, price, stock, cod_available, free_delivery, delivery_eta_days, package_length_cm, package_width_cm, package_height_cm, package_weight_kg"
    )
    .eq("slug", slug)
    .eq("visible", true)
    .eq("approval_status", "approved")
    .maybeSingle();

  if (!data) return NOT_AVAILABLE(pin, "product_not_found");
  const p = data as unknown as {
    price: number;
    stock: number;
    cod_available: boolean;
    free_delivery: boolean;
    delivery_eta_days: number | null;
    package_length_cm: number | string | null;
    package_width_cm: number | string | null;
    package_height_cm: number | string | null;
    package_weight_kg: number | string | null;
    seller_id: string | null;
  };

  const inStock = p.stock > 0;

  // GST law, not the courier: a seller with no GSTIN (or a composition one)
  // may not sell to another state, and checkout refuses it — so the answer
  // here is "no" whatever Ekart says. Asked first: it ends the check.
  const ownState = await ownStateRefusalForPincode(p.seller_id, pin);
  if (ownState) {
    return { ...NOT_AVAILABLE(pin, "own_state_only"), in_stock: inStock, seller_state: ownState.seller_state };
  }

  // Until a rate is known: free if the seller pays, else the flat fallback —
  // the same rules checkout applies (features/shipping/pricing.ts).
  const unquotedFee = p.free_delivery ? 0 : FLAT_DELIVERY_FEE;
  const deliveryFee = unquotedFee;

  const weight = num(p.package_weight_kg);
  const length = num(p.package_length_cm);
  const width = num(p.package_width_cm);
  const height = num(p.package_height_cm);

  // A listing with no package stated cannot be rated, but checkout still sells
  // it at the flat fee (migration 067), so the page must say what checkout
  // will charge rather than "unavailable". Whether Ekart delivers to the
  // pincode at all is still checked; the ETA is the seller's own, not a quote.
  if (weight == null || length == null || width == null || height == null) {
    const pinInfo = await pincodeServiceability(pin);
    if (!pinInfo.ok) {
      return {
        serviceable: false,
        pincode: pin,
        eta_days: p.delivery_eta_days,
        cod_available: false,
        delivery_fee: deliveryFee,
        in_stock: inStock,
        reason: "package_not_stated"
      };
    }
    if (!pinInfo.data.serviceable) return { ...NOT_AVAILABLE(pin, "not_serviceable"), in_stock: inStock };
    const cod = pinInfo.data.cod && (pinInfo.data.maxCod == null || p.price <= pinInfo.data.maxCod);
    const codOffered = cod && p.cod_available && p.price <= COD_MAX;
    return {
      serviceable: true,
      pincode: pin,
      eta_days: p.delivery_eta_days,
      cod_available: codOffered,
      delivery_fee: deliveryFee,
      // The flat fee (and seller-paid delivery) is the same however it is paid.
      delivery_fee_cod: codOffered ? deliveryFee : null,
      fee_basis: p.free_delivery ? "seller" : "flat",
      in_stock: inStock
    };
  }

  // The origin this listing ships from (migration 064). A marketplace has no
  // single warehouse, so "do you deliver to me" is really "does THIS seller
  // reach me" — a Kolkata seller and a Mumbai seller do not have the same
  // answer for the same buyer.
  //
  // Fetched as its own query rather than an embed: products.seller_id carries
  // no foreign key, and PostgREST needs one to join. Asking for the embed does
  // not degrade gracefully — it fails the entire product read.
  const pickups = await pickupPincodes(p.seller_id ? [p.seller_id] : []);
  const pickupPincode = p.seller_id ? pickups.get(p.seller_id) : undefined;

  // Both rates the buyer can end up paying — online, and cash on delivery,
  // where Ekart's fee depends on the amount it collects (one unit here, as on
  // a buy-now) — plus whether Ekart collects cash at this pincode at all. All
  // at once; the COD quote is skipped when the listing never offers COD.
  const parcel = { pickupPincode, deliveryPincode: pin, weightKg: weight, length_cm: length, width_cm: width, height_cm: height };
  const listingCod = p.cod_available && p.price <= COD_MAX;
  const [rates, codRates, pinInfo] = await Promise.all([
    getCourierRates({ ...parcel, cod: false, invoiceAmount: p.price }),
    listingCod ? getCourierRates({ ...parcel, cod: true, codAmount: p.price, invoiceAmount: p.price }) : Promise.resolve(null),
    pincodeServiceability(pin)
  ]);

  if (!rates.ok) {
    const fallback = NOT_AVAILABLE(pin, rates.reason);
    return { ...fallback, in_stock: inStock, delivery_fee: deliveryFee };
  }

  // Ekart's quote is the rate the parcel is booked at, so its price and
  // estimate are the ones to promise.
  const rec = rates.quote.recommended;
  const rate = Math.ceil(rec.rate);
  const rated = rate > 0 && rate <= MAX_PARCEL_DELIVERY_FEE;
  const quotedFee = p.free_delivery ? 0 : rated ? rate : unquotedFee;
  const etas = rates.quote.options
    .map(o => o.etd_days)
    .filter((n): n is number => typeof n === "number" && n > 0);

  // COD needs three things to line up: Ekart collecting cash at this pincode
  // (and up to this amount), the seller allowing it on this listing, and the
  // price inside our COD ceiling.
  const courierCod =
    pinInfo.ok && pinInfo.data.cod && (pinInfo.data.maxCod == null || p.price <= pinInfo.data.maxCod);
  const codOffered = courierCod && listingCod;

  // The COD figure follows the same rules as the prepaid one: free when the
  // seller pays, the flat fee when there is no sane rate. Unknown (null) only
  // when Ekart gave no COD answer — the page then says checkout will show it.
  let codFee: number | null = null;
  if (codOffered) {
    if (p.free_delivery || !rated) codFee = quotedFee;
    else if (codRates?.ok) {
      const codRate = Math.ceil(codRates.quote.recommended.rate);
      // Same rule as checkout's rateParcel (features/shipping/pricing.ts).
      codFee = codRate > 0 && codRate <= MAX_PARCEL_DELIVERY_FEE ? codRate : unquotedFee;
    }
  }

  return {
    serviceable: true,
    pincode: pin,
    eta_days: rec.etd_days && rec.etd_days > 0 ? rec.etd_days : etas.length ? Math.min(...etas) : p.delivery_eta_days,
    cod_available: codOffered,
    delivery_fee: quotedFee,
    delivery_fee_cod: codFee,
    fee_basis: p.free_delivery ? "seller" : rated ? "courier" : "flat",
    in_stock: inStock
  };
}

/**
 * Sellers' pickup pincodes, by seller id.
 *
 * Service-role read, and only of this one column: `sellers` also holds PAN,
 * GSTIN and street addresses, so it is not a table the anonymous storefront
 * client should read at all. The service-role client is cookieless too, so
 * this keeps the caller cacheable.
 */
async function pickupPincodes(sellerIds: string[]): Promise<Map<string, string>> {
  if (sellerIds.length === 0) return new Map();
  const { data } = await supabaseAdmin().from("sellers").select("user_id, pickup_pincode").in("user_id", sellerIds);
  const rows = (data ?? []) as Array<{ user_id: string; pickup_pincode: string | null }>;
  return new Map(rows.filter(r => r.pickup_pincode).map(r => [r.user_id, r.pickup_pincode!]));
}

export type ItemsAvailability = {
  serviceable: boolean;
  pincode: string;
  /** When the LAST box arrives — the order is only delivered once all have. */
  eta_days: number | null;
  /** A courier offers COD for every box. Listing and price rules are checkout's job. */
  cod_available: boolean;
  reason?: ProductAvailability["reason"];
};

/** A basket spanning more sellers than this is not worth this many live lookups. */
const MAX_SELLERS_CHECKED = 6;

/**
 * "Can THESE items reach THIS pincode?" — the checkout question.
 *
 * A basket is one box per seller, each leaving that seller's own pickup
 * pincode, so it is deliverable only if every one of those boxes is. Checking
 * from a single platform pincode answers for a warehouse this marketplace does
 * not have.
 */
export async function checkItemsAvailability(
  pincode: string,
  items: Array<{ product_id: string; qty: number }>
): Promise<ItemsAvailability> {
  const pin = pincode.trim();
  const none = (reason: ItemsAvailability["reason"]): ItemsAvailability => ({
    serviceable: false,
    pincode: pin,
    eta_days: null,
    cod_available: false,
    reason
  });
  if (!isValidPincode(pin)) return none("invalid_pincode");

  const qtyById = new Map<string, number>();
  for (const i of items) qtyById.set(i.product_id, (qtyById.get(i.product_id) ?? 0) + i.qty);
  if (qtyById.size === 0) return none("product_not_found");

  const { data } = await supabasePublic()
    .from("products")
    .select("id, name, seller_id, package_length_cm, package_width_cm, package_height_cm, package_weight_kg")
    .in("id", [...qtyById.keys()])
    .eq("visible", true)
    .eq("approval_status", "approved");
  const products = (data ?? []) as unknown as Array<{
    id: string;
    name: string;
    seller_id: string | null;
    package_length_cm: number | string | null;
    package_width_cm: number | string | null;
    package_height_cm: number | string | null;
    package_weight_kg: number | string | null;
  }>;
  if (products.length === 0) return none("product_not_found");

  // A product with no seller ships from the platform default origin, which
  // getCourierRates falls back to when given no pickup pincode.
  const bySeller = new Map<string, typeof products>();
  for (const p of products) {
    const key = p.seller_id ?? "";
    bySeller.set(key, [...(bySeller.get(key) ?? []), p]);
  }
  if (bySeller.size > MAX_SELLERS_CHECKED) return none("lookup_failed");

  const [pickups, pinInfo] = await Promise.all([
    pickupPincodes([...bySeller.keys()].filter(Boolean)),
    pincodeServiceability(pin)
  ]);

  const results = await Promise.all(
    [...bySeller.entries()].map(async ([sellerId, lines]): Promise<RateResult | { ok: false; reason: "package_not_stated" }> => {
      const size = deriveShipmentSize(
        lines.map(p => ({
          name: p.name,
          qty: qtyById.get(p.id) ?? 1,
          package_length_cm: num(p.package_length_cm),
          package_width_cm: num(p.package_width_cm),
          package_height_cm: num(p.package_height_cm),
          package_weight_kg: num(p.package_weight_kg)
        }))
      );
      if (!size.ok) return { ok: false, reason: "package_not_stated" };
      return getCourierRates({
        pickupPincode: sellerId ? pickups.get(sellerId) : undefined,
        deliveryPincode: pin,
        weightKg: size.size.weight_kg,
        length_cm: size.size.length_cm,
        width_cm: size.size.width_cm,
        height_cm: size.size.height_cm,
        cod: false
      });
    })
  );

  // One unreachable box makes the basket undeliverable as a whole, and that is
  // the only answer worth a warning. Any other failure means "we could not
  // tell", which must not be passed off as either yes or no.
  if (results.some(r => !r.ok && r.reason === "not_serviceable")) return none("not_serviceable");
  const failed = results.find(r => !r.ok);
  if (failed && !failed.ok) return none(failed.reason);

  let eta: number | null = 0;
  for (const r of results) {
    if (!r.ok) continue;
    const fastest = r.quote.options
      .map(o => o.etd_days)
      .filter((n): n is number => typeof n === "number" && n > 0);
    eta = eta !== null && fastest.length > 0 ? Math.max(eta, Math.min(...fastest)) : null;
  }
  // One courier (Ekart) for every box, so COD is a property of the pincode.
  const cod = pinInfo.ok && pinInfo.data.cod;

  return { serviceable: true, pincode: pin, eta_days: eta || null, cod_available: cod };
}

function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}
