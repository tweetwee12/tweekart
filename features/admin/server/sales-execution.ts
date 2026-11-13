import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { COMPANY } from "@/lib/company";
import { GST_RATE } from "@/lib/pricing";
import { stateCodeFromGstin, stateCodeFromName, stateNameFromCode } from "@/lib/gst-state-codes";
import { round2 } from "@/lib/tcs";
import { snapshotGstin } from "@/lib/gst/buyer-gstin";
import { PAGE_SIZE, type SalesQuery } from "../sales-query";
import { rpcFilter, type Paged } from "./sales";

// Admin → Sales → Execution sheet: the owner's "Sales Execution Sheet" format,
// one row per seller per order. admin_sales_execution (098) returns what the
// order froze; this module splits the GST.
//
// THE SPLIT
//   Prices are GST-inclusive, so GST is EXTRACTED, never added:
//     product   net of coupon discount → taxable = net ÷ (1 + rate), GST = net − taxable
//     delivery  the parcel's delivery charge, the same way
//   Same state (supplier = place of supply) → CGST + SGST, half each.
//   Different states → IGST.
//   Rate: the one frozen in the parcel's financial snapshot (083); B2B orders
//   have none, so the checkout rate (lib/pricing GST_RATE) applies.
//
// WHO THE SUPPLIER IS
//   B2C: the seller (Tweekart is the marketplace operator). Their state is
//   their GSTIN's own state code; without a GSTIN, the pickup godown's state.
//   B2B: Tweekart is the supplier of record (lib/company.ts), so its own
//   GSTIN (COMPANY_GSTIN) decides — unset, the split is left blank.
//   Place of supply: the delivery address's state.
//
// NEVER GUESS
//   A state that cannot be matched (free text such as "W" or a city name)
//   leaves IGST/CGST/SGST blank on that row and says why in Notes — the total
//   GST is still shown. A wrong head puts tax in the wrong account.
//
// DELIVERY
//   Taxed as the owner's sheet shows: on the delivery charge, split by the same
//   supplier-vs-delivery-state test. Note the customer invoice does not yet
//   show GST on delivery; the two differ until it does.

type Address = { name?: string | null; line1?: string | null; line2?: string | null; city?: string | null; district?: string | null; state?: string | null; pincode?: string | null };

type RawRow = {
  channel: "b2c" | "b2b";
  order_id: string;
  order_no: string;
  sold_at: string;
  order_status: string;
  payment_method: string;
  qty: number;
  seller_id: string | null;
  seller_code: string | null;
  seller_name: string | null;
  seller_gstin: string | null;
  business_address: Address | null;
  pickup: Address | null;
  customer_id: string;
  customer_name: string | null;
  buyer_gstin: string | null;
  address: Address | null;
  gross: number;
  discount: number;
  refund: number;
  delivery_fee: number;
  fee_source: string | null;
  courier_quote: number | null;
  delivered_at: string | null;
  rate_pct: number | null;
};

export type TaxSplit = { igst: number | null; cgst: number | null; sgst: number | null };

export type ExecutionRow = {
  channel: "b2c" | "b2b";
  order_id: string;
  order_no: string;
  order_date: string;
  seller_id: string | null;
  seller_code: string | null;
  seller_gstin: string | null;
  seller_name: string | null;
  seller_address: string | null;
  pickup_address: string | null;
  buyer_id: string;
  buyer_name: string | null;
  buyer_gstin: string | null;
  buyer_address: string | null;
  delivery_address: string | null;
  /** What the buyer paid for this seller's goods and delivery. */
  amount: number;
  product_taxable: number;
  product_discount: number;
  product_gst: number;
  product: TaxSplit;
  delivery_charge: number;
  delivery_discount: number;
  delivery_gst: number;
  delivery: TaxSplit;
  rate_pct: number;
  supply: "intra" | "inter" | null;
  supplier_state: string | null;
  pos_state: string | null;
  delivered_at: string | null;
  payment_mode: string;
  notes: string[];
};

function addressLine(a: Address | null): string | null {
  if (!a) return null;
  const parts = [a.line1, a.line2, a.city, a.district, a.state, a.pincode]
    .map(v => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/**
 * GST contained in a GST-inclusive amount, already split.
 *
 * Intra-state, CGST and SGST must be equal, and halving an odd-paisa GST total
 * cannot do that (₹0.61 → 0.31 + 0.31 = 0.62, a paisa more than was paid). So
 * each half is computed from the taxable value at half the rate, and the
 * taxable value is what remains: the halves are equal and the row still adds
 * back to exactly what the buyer paid.
 */
function extractSplit(inclusive: number, ratePct: number, supply: "intra" | "inter" | null): { taxable: number; gst: number; split: TaxSplit } {
  const rough = inclusive / (1 + ratePct / 100);
  if (supply === "intra") {
    const half = round2((rough * ratePct) / 200);
    const gst = round2(half * 2);
    return { taxable: round2(inclusive - gst), gst, split: { igst: 0, cgst: half, sgst: half } };
  }
  const taxable = round2(rough);
  const gst = round2(inclusive - taxable);
  return { taxable, gst, split: supply === "inter" ? { igst: gst, cgst: 0, sgst: 0 } : { igst: null, cgst: null, sgst: null } };
}

const PAYMENT: Record<string, string> = { cod: "COD", razorpay: "Prepaid (Razorpay)", bank_transfer: "Bank transfer" };

export function toExecutionRow(r: RawRow): ExecutionRow {
  const notes: string[] = [];
  const rate = r.rate_pct ?? Math.round(GST_RATE * 10000) / 100;
  // A parcel's rate is its EFFECTIVE rate from its lines' own rates (103): not a
  // slab rate means the parcel mixes items at different rates.
  if (![0, 3, 5, 12, 18, 28, 40].includes(Number(rate))) {
    notes.push(`Mixed GST rates in this parcel (effective ${Number(rate).toFixed(2)}%) — see the invoice for each item's rate`);
  }

  // Supplier state.
  let supplierCode: string | null;
  if (r.channel === "b2b") {
    supplierCode = stateCodeFromGstin(COMPANY.platformGstin);
    if (!supplierCode) notes.push("B2B: Tweekart is the supplier — set COMPANY_GSTIN to split the tax");
  } else {
    const fromGstin = stateCodeFromGstin(r.seller_gstin);
    const fromPickup = stateCodeFromName(r.pickup?.state ?? null);
    supplierCode = fromGstin ?? fromPickup ?? stateCodeFromName(r.business_address?.state ?? null);
    if (!r.seller_gstin) {
      notes.push("Bill of supply — the seller has no GSTIN, so no GST (supplier state taken from the pickup address)");
    } else if (Number(rate) === 0 && r.rate_pct !== null) {
      // 104 sends 0 for a composition seller too; a nil-rated product also lands here.
      notes.push("No GST on this parcel — composition seller or nil-rated goods");
    }
    if (fromGstin && fromPickup && fromGstin !== fromPickup) {
      notes.push(`Seller GSTIN is ${stateNameFromCode(fromGstin)} but ships from ${stateNameFromCode(fromPickup)}`);
    }
    if (!supplierCode) notes.push("Seller state not recognised — tax not split");
  }

  // Place of supply.
  const posCode = stateCodeFromName(r.address?.state ?? null);
  if (!posCode) notes.push(`Delivery state "${r.address?.state ?? ""}" not recognised — tax not split`);

  const supply: ExecutionRow["supply"] = supplierCode && posCode ? (supplierCode === posCode ? "intra" : "inter") : null;

  const productNet = round2(r.gross - r.discount);
  const p = extractSplit(productNet, rate, supply);
  const d = extractSplit(Number(r.delivery_fee), rate, supply);
  const deliveryDiscount =
    r.fee_source === "coupon" || r.fee_source === "seller" ? Math.max(0, Number(r.courier_quote ?? 0) - Number(r.delivery_fee)) : 0;
  if (r.fee_source === "seller" && deliveryDiscount > 0) notes.push("Free delivery paid by the seller");
  if (r.fee_source === "coupon" && deliveryDiscount > 0) notes.push("Free-delivery coupon — paid by Tweekart");
  if (r.refund > 0) notes.push(`₹${round2(r.refund).toLocaleString("en-IN")} refunded after the sale`);
  if (supply === null && p.gst + d.gst > 0) notes.push(`GST not split: ₹${round2(p.gst + d.gst).toLocaleString("en-IN")}`);

  const pickup = addressLine(r.pickup);
  const delivery = addressLine(r.address);
  return {
    channel: r.channel,
    order_id: r.order_id,
    order_no: r.order_no,
    order_date: r.sold_at,
    seller_id: r.seller_id,
    seller_code: r.seller_code,
    seller_gstin: r.seller_gstin,
    seller_name: r.seller_name,
    seller_address: addressLine(r.business_address) ?? pickup,
    pickup_address: pickup,
    buyer_id: r.customer_id,
    buyer_name: r.customer_name ?? r.address?.name ?? null,
    // B2C: the GSTIN the customer gave at checkout for a GST invoice, frozen in
    // the order's address snapshot — the one on the invoice. Their profile's
    // GST number has nothing to do with a consumer order. B2B: the profile's.
    buyer_gstin: r.channel === "b2c" ? snapshotGstin(r.address) : r.buyer_gstin,
    // Checkout takes one address; it is the buyer's address and the delivery address.
    buyer_address: delivery,
    delivery_address: delivery,
    amount: round2(productNet + Number(r.delivery_fee)),
    product_taxable: p.taxable,
    product_discount: round2(r.discount),
    product_gst: p.gst,
    product: p.split,
    delivery_charge: d.taxable,
    delivery_discount: round2(deliveryDiscount),
    delivery_gst: d.gst,
    delivery: d.split,
    rate_pct: rate,
    supply,
    supplier_state: stateNameFromCode(supplierCode),
    pos_state: stateNameFromCode(posCode),
    delivered_at: r.delivered_at,
    payment_mode: PAYMENT[r.payment_method] ?? r.payment_method,
    notes
  };
}

export async function listSalesExecution(
  q: SalesQuery,
  opts: { limit?: number; offset?: number } = {}
): Promise<Paged<ExecutionRow>> {
  const { data, error } = await supabaseAdmin().rpc("admin_sales_execution", {
    p: rpcFilter(q, q.filters),
    p_limit: opts.limit ?? PAGE_SIZE,
    p_offset: opts.offset ?? (q.page - 1) * PAGE_SIZE
  });
  if (error) throw new Error(`admin_sales_execution failed: ${error.message}`);
  const raw = data as Paged<RawRow>;
  return { total: raw.total, rows: raw.rows.map(toExecutionRow) };
}

/** Column totals for the rows shown — every figure, not only the page. */
export function executionTotals(rows: ExecutionRow[]) {
  const t = {
    amount: 0, product_taxable: 0, product_discount: 0, p_igst: 0, p_cgst: 0, p_sgst: 0,
    delivery_charge: 0, delivery_discount: 0, d_igst: 0, d_cgst: 0, d_sgst: 0, unsplit: 0
  };
  for (const r of rows) {
    t.amount += r.amount;
    t.product_taxable += r.product_taxable;
    t.product_discount += r.product_discount;
    t.delivery_charge += r.delivery_charge;
    t.delivery_discount += r.delivery_discount;
    if (r.supply === null) t.unsplit += r.product_gst + r.delivery_gst;
    t.p_igst += r.product.igst ?? 0;
    t.p_cgst += r.product.cgst ?? 0;
    t.p_sgst += r.product.sgst ?? 0;
    t.d_igst += r.delivery.igst ?? 0;
    t.d_cgst += r.delivery.cgst ?? 0;
    t.d_sgst += r.delivery.sgst ?? 0;
  }
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, round2(v)])) as typeof t;
}
