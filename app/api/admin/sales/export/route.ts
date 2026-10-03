import { writeAuditLog } from "@/features/admin/audit";
import {
  getCategoryPerformance,
  listAgentSales,
  listProductPerformance,
  listSalesTransactions,
  listSellerSales,
  type CategoryNode
} from "@/features/admin/server/sales";
import { listSalesExecution } from "@/features/admin/server/sales-execution";
import { salesRoute } from "@/features/admin/server/sales-route";
import { STATUS_LABEL } from "@/features/admin/sales-query";
import { csvResponse, toCsv } from "@/lib/csv";

// GET /api/admin/sales/export?tab=…&<same filters as the page> — the current
// tab's data as CSV, every row (up to EXPORT_LIMIT), with the page's filters
// and sort. Logged: the file carries customer contacts and seller money.

const EXPORT_LIMIT = 10000;
const label = (s: string | null | undefined) => (s ? STATUS_LABEL[s] ?? s : "");

export const GET = salesRoute(async ({ q, adminId }) => {
  let headers: string[];
  let rows: Array<Array<string | number | null>>;
  let name: string;

  if (q.tab === "execution") {
    // The owner's Sales Execution Sheet, column for column (A–X), plus the
    // order number and Notes. A tax head that does not apply is left blank,
    // as in the sheet; a split that could not be made is blank and explained.
    const r = await listSalesExecution(q, { limit: EXPORT_LIMIT, offset: 0 });
    const head = (v: number | null) => (v === null || v === 0 ? "" : v);
    const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "");
    name = "sales-execution-sheet";
    headers = [
      "Order date", "Seller Id", "Seller GST", "Seller Name", "Seller Address", "Pickup Godown Address",
      "Buyer ID", "Buyer Name", "Buyer's GST", "Buyers Address", "Buyer Delivery Address",
      "Amount", "Product Taxable Amount", "Discount", "IGST", "CGST", "SGST",
      "Delivery Charge", "Discount", "IGST", "CGST", "SGST",
      "Delivery Date", "Payment Mode", "Order No", "Notes"
    ];
    rows = r.rows.map(x => [
      day(x.order_date), x.seller_code ?? x.seller_id, x.seller_gstin, x.seller_name, x.seller_address, x.pickup_address,
      x.buyer_id, x.buyer_name, x.buyer_gstin, x.buyer_address, x.delivery_address,
      x.amount, x.product_taxable, head(x.product_discount), head(x.product.igst), head(x.product.cgst), head(x.product.sgst),
      x.delivery_charge, head(x.delivery_discount), head(x.delivery.igst), head(x.delivery.cgst), head(x.delivery.sgst),
      day(x.delivered_at), x.payment_mode, x.order_no,
      [x.supply === "intra" ? `Intra-state ${x.rate_pct}%` : x.supply === "inter" ? `Inter-state ${x.rate_pct}%` : "", ...x.notes].filter(Boolean).join("; ")
    ]);
  } else if (q.tab === "sellers") {
    const r = await listSellerSales(q, { limit: EXPORT_LIMIT, offset: 0 });
    name = "seller-sales";
    headers = ["Seller", "Orders", "Units sold", "Gross sales", "Discounts", "Returns/refunds", "Net sales", "Platform commission", "Seller earnings", "Paid to seller (period)", "Pending payout (now)"];
    rows = r.rows.map(s => [s.seller_name, s.orders, s.units, s.gross, s.discount, s.refunds, s.net, s.commission, s.seller_earnings, s.paid, s.pending_payout]);
  } else if (q.tab === "products") {
    const r = await listProductPerformance(q, { limit: EXPORT_LIMIT, offset: 0 });
    name = "product-performance";
    headers = ["Product", "SKU", "Seller", "Category", "Units sold", "Orders", "Gross sales", "Net sales", "Average selling price", "Refunded units", "Current stock"];
    rows = r.rows.map(p => [p.product_name, p.sku, p.seller_name, p.category_name, p.units, p.orders, p.gross, p.net, p.asp, p.refunded_units, p.current_stock]);
  } else if (q.tab === "categories") {
    const tree = await getCategoryPerformance(q);
    name = "category-brand-performance";
    headers = ["Category", "Subcategory", "Brand", "Product", "Level", "Gross sales", "Net sales", "Units sold", "Orders", "Platform commission", "Refunds"];
    rows = [];
    const walk = (n: CategoryNode, path: string[]) => {
      const p = [...path, n.label];
      rows.push([p[0] ?? "", p[1] ?? "", p[2] ?? "", p[3] ?? "", n.level, n.gross, n.net, n.units, n.orders, n.commission, n.refunds]);
      n.children.forEach(c => walk(c, p));
    };
    tree.forEach(n => walk(n, []));
  } else if (q.tab === "agents") {
    const r = await listAgentSales(q);
    name = "agent-sales";
    headers = ["Agent", "Referral code", "Referred customers", "Referred in period", "Orders", "Gross sales", "Net sales", "Coins earned", "Coins reversed"];
    rows = r.map(a => [a.agent_name, a.referral_code, a.referred, a.referred_in_period, a.orders, a.gross, a.net, a.coins_earned, a.coins_reversed]);
  } else {
    const r = await listSalesTransactions(q, { limit: EXPORT_LIMIT, offset: 0 });
    name = "sales-transactions";
    headers = [
      "Order ID", "Date (IST)", "Customer", "Customer email", "Order type", "Seller", "Products", "Quantity",
      "Gross amount", "Discount", "Shipping", "Tax (included)", "Net order value", "Platform commission",
      "Seller earnings", "Payment method", "Payment status", "Order status", "Financial status", "Refund amount"
    ];
    rows = r.rows.map(t => [
      t.order_no,
      new Date(t.sold_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      t.customer_name, t.customer_email, t.channel.toUpperCase(), t.sellers.join("; "), t.products.join("; "), t.qty,
      t.gross, t.discount, t.shipping, t.tax, t.net, t.commission, t.seller_earnings,
      label(t.payment_method), label(t.payment_status), label(t.order_status), label(t.financial_status), t.refund
    ]);
  }

  await writeAuditLog({
    actor_user_id: adminId,
    entity_type: "sales_report",
    entity_id: null,
    action: "export",
    payload: { tab: q.tab, from: q.fromDate, to: q.toDate, filters: q.filters, rows: rows.length }
  });

  return csvResponse(toCsv(headers, rows), `tweekart-${name}-${q.fromDate}-to-${q.toDate}.csv`);
});
