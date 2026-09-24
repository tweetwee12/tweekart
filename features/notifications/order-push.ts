import "server-only";
import { after } from "next/server";
import { rupees } from "@/lib/format";
import { sendPushToUser } from "@/lib/push";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Copy = { title: string; body: string };
type OrderRow = { user_id: string | null; order_no: string; total: number };

// What the customer is told when one seller's parcel moves. "placed" and
// "packed" are left out: the first has its own message (orderPlaced), and the
// second means "courier booked", which is noise to a buyer.
const PARCEL_COPY: Partial<Record<string, (order: string, seller: string) => Copy>> = {
  confirmed: (order, seller) => ({
    title: `Order ${order} confirmed`,
    body: `${seller} has accepted your order and is getting it ready.`
  }),
  shipped: (order, seller) => ({
    title: `Order ${order} shipped`,
    body: `Your parcel from ${seller} is on its way.`
  }),
  delivered: (order, seller) => ({
    title: `Order ${order} delivered`,
    body: `Your parcel from ${seller} has been delivered.`
  }),
  cancelled: (order, seller) => ({
    title: `Order ${order} cancelled`,
    body: `${seller} cancelled their part of your order. Tap to see the details.`
  })
};

// An admin setting the status of the whole order (every parcel follows).
const ORDER_COPY: Partial<Record<string, (order: string) => Copy>> = {
  confirmed: order => ({ title: `Order ${order} confirmed`, body: "Your order has been confirmed and is being prepared." }),
  shipped: order => ({ title: `Order ${order} shipped`, body: "Your order is on its way." }),
  delivered: order => ({ title: `Order ${order} delivered`, body: "Your order has been delivered." }),
  cancelled: order => ({ title: `Order ${order} cancelled`, body: "Your order has been cancelled. Tap to see the details." })
};

async function loadOrder(orderId: string): Promise<OrderRow | null> {
  const { data } = await supabaseAdmin().from("orders").select("user_id, order_no, total").eq("id", orderId).maybeSingle();
  return (data as OrderRow | null) ?? null;
}

async function pushForOrder(orderId: string, build: (o: OrderRow) => Promise<Copy | null> | Copy | null): Promise<void> {
  const order = await loadOrder(orderId);
  if (!order?.user_id) return;
  const copy = await build(order);
  if (!copy) return;
  await sendPushToUser(order.user_id, { ...copy, data: { orderId }, tag: `order-${orderId}` });
}

/**
 * Runs a push after the response is sent (next/server `after`), so neither a
 * user's click nor a webhook waits on Firebase; outside a request (scripts,
 * tests) it simply runs in the background. Call only once the change it
 * announces has actually been written.
 */
function schedule(run: () => Promise<void>): void {
  const task = () => run().catch(err => console.error("push: order notification failed", err));
  try {
    after(task);
  } catch {
    void task();
  }
}

/** One seller's parcel moved (seller action, or Ekart tracking). */
export function notifyParcelStatus(orderId: string, sellerId: string, status: string): void {
  const copy = PARCEL_COPY[status];
  if (!copy) return;
  schedule(() =>
    pushForOrder(orderId, async o => {
      const { data } = await supabaseAdmin().from("sellers").select("business_name").eq("user_id", sellerId).maybeSingle();
      return copy(o.order_no, (data as { business_name: string } | null)?.business_name ?? "The seller");
    })
  );
}

/** An admin overrode the status of the whole order. */
export function notifyOrderStatus(orderId: string, status: string): void {
  const copy = ORDER_COPY[status];
  if (!copy) return;
  schedule(() => pushForOrder(orderId, o => copy(o.order_no)));
}

/** Payment captured (online) or cash on delivery confirmed. */
export function notifyOrderPlaced(orderId: string, method: "online" | "cod"): void {
  schedule(() =>
    pushForOrder(orderId, o => ({
      title: `Order ${o.order_no} placed`,
      body:
        method === "cod"
          ? `Your order of ${rupees(o.total)} is placed. Pay in cash when it arrives.`
          : `We have received your payment of ${rupees(o.total)}. We will let you know when it ships.`
    }))
  );
}

/** Unpaid orders the expiry sweep cancelled (their stock is released). */
export function notifyPaymentExpired(orderIds: string[]): void {
  for (const orderId of orderIds) {
    schedule(() =>
      pushForOrder(orderId, o => ({
        title: `Order ${o.order_no} cancelled`,
        body: "Payment was not completed in time, so the order was cancelled. You can place it again."
      }))
    );
  }
}

/** Money sent back to the customer — a direct refund or a completed return. */
export function notifyRefund(orderId: string, amount: number | null): void {
  schedule(() =>
    pushForOrder(orderId, o => ({
      title: `Refund issued for order ${o.order_no}`,
      body: `${amount != null ? rupees(amount) : "Your refund"} is on its way to your original payment method. Banks usually take 5-7 working days.`
    }))
  );
}

/** An admin decided a return request. */
export function notifyReturnDecision(orderId: string, decision: "approved" | "rejected" | "received"): void {
  schedule(() =>
    pushForOrder(orderId, o =>
      decision === "approved"
        ? { title: `Return approved for order ${o.order_no}`, body: "Your return request has been approved. Tap to see the next steps." }
        : decision === "received"
          ? { title: `Return received for order ${o.order_no}`, body: "We have received your returned item. Your refund is being processed." }
          : { title: `Return declined for order ${o.order_no}`, body: "Your return request was not approved. Tap to see why." }
    )
  );
}
