import "server-only";
import { rupees } from "@/lib/format";
import { sendPushToUser } from "@/lib/push";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * The daily reminder run (/api/cron/engagement): the customer notifications
 * no single request triggers. Every message is a reminder — skipped for
 * customers who turned reminders off (notification_prefs, 079) — and is sent
 * at most once per thing it is about, so a re-run can never repeat one.
 *
 *  - Wishlist price drop / back in stock, from the product_watch_events queue
 *    a trigger on products fills (079).
 *  - Cart price drop (from the same queue, against the price the item was
 *    added at), cart low stock, and abandoned cart.
 *  - Review request, a few days after delivery.
 *
 * Bounded per run so one invocation stays well inside the function limit.
 */

type ProductInfo = { id: string; slug: string; name: string; price: number; stock: number; images: string[] };

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const short = (name: string) => (name.length > 48 ? `${name.slice(0, 45)}…` : name);

export type EngagementResult = {
  watchEvents: number;
  wishlistPriceDrop: number;
  wishlistBackInStock: number;
  cartPriceDrop: number;
  cartLowStock: number;
  cartAbandoned: number;
  reviewRequests: number;
};

export async function runEngagement(): Promise<EngagementResult> {
  const out: EngagementResult = {
    watchEvents: 0,
    wishlistPriceDrop: 0,
    wishlistBackInStock: 0,
    cartPriceDrop: 0,
    cartLowStock: 0,
    cartAbandoned: 0,
    reviewRequests: 0
  };
  // One cart nudge per customer per run, whichever comes first.
  const cartNudged = new Set<string>();
  await drainWatchEvents(out, cartNudged);
  await cartReminders(out, cartNudged);
  await reviewRequests(out);
  return out;
}

async function products(ids: string[]): Promise<Map<string, ProductInfo>> {
  if (ids.length === 0) return new Map();
  const { data } = await supabaseAdmin().from("products").select("id, slug, name, price, stock, images").in("id", ids);
  return new Map(((data ?? []) as ProductInfo[]).map(p => [p.id, p]));
}

/** Wishlist + cart messages for price drops and restocks queued by the trigger. */
async function drainWatchEvents(out: EngagementResult, cartNudged: Set<string>): Promise<void> {
  const sb = supabaseAdmin();
  const { data } = await sb
    .from("product_watch_events")
    .select("id, product_id, kind, old_price, new_price")
    .is("processed_at", null)
    .order("id")
    .limit(300);
  const events = (data ?? []) as Array<{ id: number; product_id: string; kind: string; old_price: number | null; new_price: number | null }>;
  if (events.length === 0) return;
  out.watchEvents = events.length;

  const productIds = [...new Set(events.map(e => e.product_id))];
  const [info, { data: wl }, { data: ci }] = await Promise.all([
    products(productIds),
    sb.from("wishlist_items").select("user_id, product_id").in("product_id", productIds),
    sb.from("cart_items").select("product_id, price_at_add, carts!inner(user_id)").in("product_id", productIds)
  ]);
  const wishers = new Map<string, string[]>();
  for (const w of (wl ?? []) as Array<{ user_id: string; product_id: string }>) {
    wishers.set(w.product_id, [...(wishers.get(w.product_id) ?? []), w.user_id]);
  }
  const carters = new Map<string, Array<{ userId: string; priceAtAdd: number }>>();
  for (const c of (ci ?? []) as unknown as Array<{ product_id: string; price_at_add: number; carts: { user_id: string | null } }>) {
    if (!c.carts?.user_id) continue;
    carters.set(c.product_id, [...(carters.get(c.product_id) ?? []), { userId: c.carts.user_id, priceAtAdd: c.price_at_add }]);
  }

  for (const e of events) {
    const p = info.get(e.product_id);
    // Only if it is still true now (a price can rise again before the run).
    if (p) {
      const route = `/products/${p.slug}`;
      const image = p.images?.[0];
      if (e.kind === "price_drop" && e.new_price != null && p.price <= e.new_price) {
        for (const userId of wishers.get(p.id) ?? []) {
          const sent = await sendPushToUser(userId, {
            type: "wishlist_price_drop",
            category: "offers",
            title: "Price drop on your wishlist",
            body: `Good news! ${short(p.name)} is now ${rupees(p.price)}.`,
            route,
            imageUrl: image,
            entity: { type: "product", id: `${p.id}:${p.price}` },
            pref: "reminders",
            once: {}
          });
          if (sent) out.wishlistPriceDrop++;
        }
        for (const c of carters.get(p.id) ?? []) {
          if (c.priceAtAdd <= p.price || cartNudged.has(c.userId)) continue;
          const sent = await sendPushToUser(c.userId, {
            type: "cart_price_drop",
            category: "offers",
            title: "An item in your cart just got cheaper",
            body: `${short(p.name)} dropped from ${rupees(c.priceAtAdd)} to ${rupees(p.price)}.`,
            route: "/cart",
            imageUrl: image,
            entity: { type: "product", id: `${p.id}:${p.price}` },
            pref: "reminders",
            once: {}
          });
          if (sent) {
            out.cartPriceDrop++;
            cartNudged.add(c.userId);
          }
        }
      }
      if (e.kind === "back_in_stock" && p.stock > 0) {
        for (const userId of wishers.get(p.id) ?? []) {
          const sent = await sendPushToUser(userId, {
            type: "wishlist_back_in_stock",
            category: "offers",
            title: "Back in stock",
            body: `${short(p.name)} from your wishlist is back in stock. Grab it before it goes again.`,
            route,
            imageUrl: image,
            entity: { type: "product", id: p.id },
            pref: "reminders",
            once: { withinDays: 7 }
          });
          if (sent) out.wishlistBackInStock++;
        }
      }
    }
  }
  await sb.from("product_watch_events").update({ processed_at: new Date().toISOString() }).in("id", events.map(e => e.id));
}

/** Low stock on something in a cart, then carts left alone for a day. */
async function cartReminders(out: EngagementResult, cartNudged: Set<string>): Promise<void> {
  const sb = supabaseAdmin();
  const { data } = await sb
    .from("cart_items")
    .select("cart_id, product_id, qty, added_at, carts!inner(user_id)")
    .gte("added_at", ago(14))
    .limit(2000);
  const rows = (data ?? []) as unknown as Array<{ cart_id: string; product_id: string; qty: number; added_at: string; carts: { user_id: string | null } }>;
  const byUser = new Map<string, { cartId: string; items: typeof rows; newest: number }>();
  for (const r of rows) {
    const userId = r.carts?.user_id;
    if (!userId) continue;
    const cur = byUser.get(userId) ?? { cartId: r.cart_id, items: [], newest: 0 };
    cur.items.push(r);
    cur.newest = Math.max(cur.newest, Date.parse(r.added_at));
    byUser.set(userId, cur);
  }
  const info = await products([...new Set(rows.map(r => r.product_id))]);

  for (const [userId, cart] of byUser) {
    if (cartNudged.has(userId)) continue;

    // Low stock: something they want may sell out.
    const scarce = cart.items.map(i => info.get(i.product_id)).find(p => p && p.stock > 0 && p.stock <= 3);
    if (scarce) {
      const sent = await sendPushToUser(userId, {
        type: "cart_low_stock",
        category: "orders",
        title: "Selling out soon",
        body: `Only ${scarce.stock} left of ${short(scarce.name)} in your cart. Check out before it's gone.`,
        route: "/cart",
        imageUrl: scarce.images?.[0],
        entity: { type: "product", id: scarce.id },
        pref: "reminders",
        once: { withinDays: 7 }
      });
      if (sent) {
        out.cartLowStock++;
        cartNudged.add(userId);
        continue;
      }
    }

    // Abandoned: nothing added for a day (ordering empties the cart, so what
    // is left was not bought).
    if (Date.now() - cart.newest < DAY) continue;
    const count = cart.items.reduce((n, i) => n + i.qty, 0);
    const sent = await sendPushToUser(userId, {
      type: "cart_abandoned",
      category: "orders",
      title: "Your cart is waiting",
      body: `You left ${count} item${count === 1 ? "" : "s"} in your cart. Complete your order before they sell out.`,
      route: "/cart",
      entity: { type: "cart", id: cart.cartId },
      pref: "reminders",
      once: { withinDays: 7 }
    });
    if (sent) {
      out.cartAbandoned++;
      cartNudged.add(userId);
    }
  }
}

/** A few days after delivery, ask for a review of anything not yet reviewed. */
async function reviewRequests(out: EngagementResult): Promise<void> {
  const sb = supabaseAdmin();
  const { data } = await sb
    .from("orders")
    .select("id, user_id, order_no, order_items(product_id, name)")
    .eq("status", "delivered")
    .gte("delivered_at", ago(14))
    .lte("delivered_at", ago(3))
    .limit(300);
  const orders = (data ?? []) as Array<{ id: string; user_id: string | null; order_no: string; order_items: Array<{ product_id: string | null; name: string }> }>;
  for (const o of orders) {
    if (!o.user_id) continue;
    const productIds = o.order_items.map(i => i.product_id).filter((x): x is string => !!x);
    if (productIds.length === 0) continue;
    const { data: reviewed } = await sb.from("reviews").select("product_id").eq("user_id", o.user_id).in("product_id", productIds);
    const done = new Set(((reviewed ?? []) as Array<{ product_id: string }>).map(r => r.product_id));
    const first = o.order_items.find(i => i.product_id && !done.has(i.product_id));
    if (!first) continue;
    const sent = await sendPushToUser(o.user_id, {
      type: "review_request",
      category: "orders",
      title: "How was your purchase?",
      body: `Tell other shoppers what you think of ${short(first.name)}. It takes a minute.`,
      // The order page's items carry a Rate button.
      route: `/account/orders/${o.id}?tab=review`,
      entity: { type: "order", id: o.id },
      pref: "reminders",
      once: {}
    });
    if (sent) out.reviewRequests++;
  }
}
