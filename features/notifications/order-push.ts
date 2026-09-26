import "server-only";
import { after } from "next/server";
import { rupees } from "@/lib/format";
import { sendPushToUser, type NotificationCategory } from "@/lib/push";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Copy = { title: string; body: string };
/** What a message is, for the notification centre's history and tabs (078). */
type Kind = {
  type: string;
  category: NotificationCategory;
  /** Send once per `entityId` (default: the order) — optionally within N days. */
  once?: { withinDays?: number };
  entityId?: string;
};
type OrderRow = { user_id: string | null; order_no: string; total: number };

// What the customer is told when one seller's parcel moves. "placed" is left
// out: it has its own message (orderPlaced).
const PARCEL_COPY: Partial<Record<string, (order: string, seller: string) => Copy>> = {
  packed: (order, seller) => ({
    title: `Order ${order} is being prepared`,
    body: `${seller} has packed your order. The courier will pick it up soon.`
  }),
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

async function pushForOrder(orderId: string, kind: Kind, build: (o: OrderRow) => Promise<Copy | null> | Copy | null): Promise<void> {
  const order = await loadOrder(orderId);
  if (!order?.user_id) return;
  const copy = await build(order);
  if (!copy) return;
  await sendPushToUser(order.user_id, {
    ...copy,
    type: kind.type,
    category: kind.category,
    ...(kind.once ? { once: kind.once } : {}),
    // A tap opens the order (the app's route = the website's path).
    route: `/account/orders/${orderId}`,
    entity: { type: "order", id: kind.entityId ?? orderId },
    data: { orderId },
    tag: `order-${orderId}`
  });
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
    pushForOrder(orderId, { type: `order_${status}`, category: "orders" }, async o => {
      const { data } = await supabaseAdmin().from("sellers").select("business_name").eq("user_id", sellerId).maybeSingle();
      return copy(o.order_no, (data as { business_name: string } | null)?.business_name ?? "The seller");
    })
  );
}

/** An admin overrode the status of the whole order. */
export function notifyOrderStatus(orderId: string, status: string): void {
  const copy = ORDER_COPY[status];
  if (!copy) return;
  schedule(() => pushForOrder(orderId, { type: `order_${status}`, category: "orders" }, o => copy(o.order_no)));
}

/** Payment captured (online) or cash on delivery confirmed. */
export function notifyOrderPlaced(orderId: string, method: "online" | "cod"): void {
  schedule(() =>
    pushForOrder(orderId, method === "cod" ? { type: "order_placed", category: "orders" } : { type: "payment_success", category: "payments" }, o => ({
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
      pushForOrder(orderId, { type: "payment_expired", category: "payments" }, o => ({
        title: `Order ${o.order_no} cancelled`,
        body: "Payment was not completed in time, so the order was cancelled. You can place it again."
      }))
    );
  }
}

/** Money sent back to the customer — a direct refund or a completed return. */
export function notifyRefund(orderId: string, amount: number | null): void {
  schedule(() =>
    pushForOrder(orderId, { type: "refund_issued", category: "payments" }, o => ({
      title: `Refund issued for order ${o.order_no}`,
      body: `${amount != null ? rupees(amount) : "Your refund"} is on its way to your original payment method. Banks usually take 5-7 working days.`
    }))
  );
}

/** An admin decided a return request. */
export function notifyReturnDecision(orderId: string, decision: "approved" | "rejected" | "received"): void {
  schedule(() =>
    pushForOrder(orderId, { type: `return_${decision}`, category: "orders" }, o =>
      decision === "approved"
        ? { title: `Return approved for order ${o.order_no}`, body: "Your return request has been approved. Tap to see the next steps." }
        : decision === "received"
          ? { title: `Return received for order ${o.order_no}`, body: "We have received your returned item. Your refund is being processed." }
          : { title: `Return declined for order ${o.order_no}`, body: "Your return request was not approved. Tap to see why." }
    )
  );
}

/**
 * A courier update worth interrupting for, from Ekart's tracking feed:
 * "out for delivery" and failed delivery attempts. Once per parcel per day,
 * since Ekart repeats a status across scans.
 */
export function notifyTrackingEvent(orderId: string, sellerId: string, courierStatus: string): void {
  const s = courierStatus.toUpperCase();
  const outForDelivery = /OUT[ _-]?FOR[ _-]?DELIVERY/.test(s);
  const failed = /UNDELIVERED|NOT DELIVERED|DELIVERY FAILED|DELIVERY ATTEMPT|ATTEMPTED/.test(s);
  if (!outForDelivery && !failed) return;
  const kind: Kind = {
    type: outForDelivery ? "order_out_for_delivery" : "order_delivery_failed",
    category: "orders",
    once: { withinDays: 1 },
    entityId: `${orderId}:${sellerId}`
  };
  schedule(() =>
    pushForOrder(orderId, kind, o =>
      outForDelivery
        ? { title: `Order ${o.order_no} is out for delivery`, body: "Your package will arrive today. Keep your phone handy for the delivery agent." }
        : { title: `Delivery attempt failed for order ${o.order_no}`, body: "We couldn't complete your delivery. The courier will try again — tap to see the details." }
    )
  );
}

/** Razorpay reported a failed payment on an order still awaiting payment. */
export function notifyPaymentFailed(orderId: string): void {
  schedule(() =>
    pushForOrder(orderId, { type: "payment_failed", category: "payments", once: { withinDays: 1 } }, o => ({
      title: `Payment failed for order ${o.order_no}`,
      body: `Your payment of ${rupees(o.total)} didn't go through. Tap to try again — your order is saved.`
    }))
  );
}

/** Razorpay confirmed a refund has reached the customer's account. */
export function notifyRefundCompleted(orderId: string, amount: number | null, refundId: string): void {
  schedule(() =>
    pushForOrder(orderId, { type: "refund_completed", category: "payments", once: {}, entityId: `${orderId}:${refundId}` }, o => ({
      title: `Refund completed for order ${o.order_no}`,
      body: `${amount != null ? rupees(amount) : "Your refund"} has been refunded to your original payment method.`
    }))
  );
}

/** The customer asked to return an order. */
export function notifyReturnRequested(orderId: string): void {
  schedule(() =>
    pushForOrder(orderId, { type: "return_requested", category: "orders" }, o => ({
      title: `Return requested for order ${o.order_no}`,
      body: "We have received your return request and will review it within 2 working days."
    }))
  );
}
