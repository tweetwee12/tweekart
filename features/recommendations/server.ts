import "server-only";
import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getProductsByIds } from "@/features/products/queries";
import { getCourierRates, pincodeServiceability, isEkartConfigured } from "@/lib/ekart";
import { isValidPincode } from "@/lib/pincode";
import { EMPTY_SIGNALS, rankFeed, rankRelated, type RankItem, type Signals } from "@/lib/recommendations";
import type { Product } from "@/lib/types";

/**
 * The personalised homepage product grid (migration 092, lib/recommendations.ts).
 *
 * The page itself stays static: it renders the new-visitor order (popular +
 * new) with the HTML. The browser then asks POST /api/feed/home for this
 * shopper's order, sending its on-device activity; signed-in customers'
 * purchases, cart, wishlist and recent views are added here from our own
 * tables. The response is the whole ranked id list plus the first page, and
 * the client pages through that fixed list (POST /api/feed/products), so a
 * new view mid-scroll cannot reshuffle it into duplicates or gaps.
 *
 * Privacy: device activity is used for this one ranking and never stored or
 * logged. A switch-off (device or account, 092) means no history is read at
 * all and the grid keeps the admin's CMS order.
 */

export const FEED_PAGE_SIZE = 50;
/** Most candidates looked at for one page — covers products hidden for delivery or stock. */
const PAGE_SCAN = FEED_PAGE_SIZE * 3;
const MAX_IDS = 1000;
const ROUTE_CHECK_TIMEOUT_MS = 2500;

type Catalog = { items: RankItem[]; pickupBySeller: Record<string, string>; sellerOf: Record<string, string | null> };

/** Every live product with what ranking needs. Same for everyone; cached two minutes. */
const getRankingCatalog = unstable_cache(
  async (): Promise<Catalog> => {
    const sb = supabaseAdmin();
    const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
    const [{ data: rows, error }, { data: pop }] = await Promise.all([
      sb
        .from("products")
        .select("id, slug, name, category_id, brand_id, seller_id, price, created_at, rating_avg, rating_count, brand:brands(name), category:categories(name)")
        .eq("approval_status", "approved")
        .eq("visible", true)
        .gt("stock", 0)
        .eq("b2c_available", true)
        .limit(5000),
      sb.rpc("recommendation_popularity", { p_since: since })
    ]);
    if (error) throw error;
    const popBy = new Map(
      ((pop ?? []) as Array<{ product_id: string; views: number | string; units: number | string }>).map(r => [
        r.product_id,
        { views: Number(r.views), units: Number(r.units) }
      ])
    );
    type R = {
      id: string;
      slug: string;
      name: string;
      category_id: string | null;
      brand_id: string | null;
      seller_id: string | null;
      price: number;
      created_at: string;
      rating_avg: number | string;
      rating_count: number;
      brand: { name: string } | null;
      category: { name: string } | null;
    };
    const list = (rows ?? []) as unknown as R[];
    const items: RankItem[] = list.map(r => ({
      id: r.id,
      slug: r.slug,
      category_id: r.category_id,
      brand_id: r.brand_id,
      price: r.price,
      created_at: Date.parse(r.created_at),
      rating_avg: Number(r.rating_avg) || 0,
      rating_count: r.rating_count ?? 0,
      text: [r.name, r.brand?.name, r.category?.name].filter(Boolean).join(" ").toLowerCase(),
      views: popBy.get(r.id)?.views ?? 0,
      units: popBy.get(r.id)?.units ?? 0
    }));
    const sellerOf: Record<string, string | null> = {};
    for (const r of list) sellerOf[r.id] = r.seller_id;
    const sellerIds = [...new Set(list.map(r => r.seller_id).filter((s): s is string => !!s))];
    const pickupBySeller: Record<string, string> = {};
    if (sellerIds.length) {
      const { data: sellers } = await sb.from("sellers").select("user_id, pickup_pincode").in("user_id", sellerIds);
      for (const s of (sellers ?? []) as Array<{ user_id: string; pickup_pincode: string | null }>) {
        if (s.pickup_pincode) pickupBySeller[s.user_id] = s.pickup_pincode;
      }
    }
    return { items, pickupBySeller, sellerOf };
  },
  ["recommendation-catalog-v1"],
  { revalidate: 120, tags: ["catalog"] }
);

/** The new-visitor order, for the static first render. */
export async function coldStartPage(): Promise<Product[]> {
  const { items } = await getRankingCatalog();
  const { ids } = rankFeed(items, EMPTY_SIGNALS, { seed: "static" });
  return getProductsByIds(ids.slice(0, FEED_PAGE_SIZE));
}

/** A signed-in customer's own activity, and whether they allow it to be used. */
async function accountSignals(userId: string): Promise<{ enabled: boolean; signals: Signals; pincode: string | null }> {
  const sb = supabaseAdmin();
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const viewsSince = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const [{ data: profile }, { data: orders }, { data: cart }, { data: wish }, { data: views }, { data: addr }] = await Promise.all([
    sb.from("user_profiles").select("personalized_recommendations").eq("user_id", userId).maybeSingle(),
    sb
      .from("orders")
      .select("placed_at, items:order_items(product_id)")
      .eq("user_id", userId)
      .not("status", "in", "(pending_payment,cancelled)")
      .gte("placed_at", since)
      .limit(100),
    sb.from("carts").select("items:cart_items(product_id, added_at)").eq("user_id", userId).maybeSingle(),
    sb.from("wishlist_items").select("product_id, added_at").eq("user_id", userId).limit(100),
    sb
      .from("analytics_events")
      .select("product_id, created_at")
      .eq("user_id", userId)
      .eq("event_type", "product_view")
      .not("product_id", "is", null)
      .gte("created_at", viewsSince)
      .order("created_at", { ascending: false })
      .limit(200),
    sb.from("addresses").select("pincode, is_default").eq("user_id", userId).order("is_default", { ascending: false }).limit(1)
  ]);
  const enabled = (profile as { personalized_recommendations?: boolean } | null)?.personalized_recommendations !== false;
  const pincode = ((addr ?? []) as Array<{ pincode: string }>)[0]?.pincode ?? null;
  if (!enabled) return { enabled, signals: EMPTY_SIGNALS, pincode };

  const at = (iso: string | null | undefined) => (iso ? Date.parse(iso) : Date.now());
  return {
    enabled,
    pincode,
    signals: {
      purchased: ((orders ?? []) as Array<{ placed_at: string; items: Array<{ product_id: string | null }> }>).flatMap(o =>
        o.items.filter(i => i.product_id).map(i => ({ id: i.product_id!, at: at(o.placed_at) }))
      ),
      carted: ((cart as { items?: Array<{ product_id: string; added_at: string }> } | null)?.items ?? []).map(i => ({
        id: i.product_id,
        at: at(i.added_at)
      })),
      wishlisted: ((wish ?? []) as Array<{ product_id: string; added_at: string }>).map(w => ({ id: w.product_id, at: at(w.added_at) })),
      viewed: ((views ?? []) as Array<{ product_id: string; created_at: string }>).map(v => ({ id: v.product_id, at: at(v.created_at) })),
      searched: []
    }
  };
}

/** What the browser sends: its own recent activity. Products may be named by id or slug. */
export type DeviceActivity = {
  viewed?: Array<{ p: string; at: number }>;
  carted?: Array<{ p: string; at: number }>;
  searched?: string[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validate and resolve device activity against the live catalogue; anything unknown is dropped. */
function deviceSignals(raw: unknown, items: RankItem[]): Signals {
  const a = (raw && typeof raw === "object" ? raw : {}) as DeviceActivity;
  const idBySlug = new Map(items.map(p => [p.slug, p.id]));
  const ids = new Set(items.map(p => p.id));
  const now = Date.now();
  const resolve = (list: unknown, cap: number) =>
    (Array.isArray(list) ? list : [])
      .slice(0, cap)
      .map(e => {
        const p = typeof e?.p === "string" ? e.p.slice(0, 200) : "";
        const id = UUID.test(p) ? (ids.has(p) ? p : null) : (idBySlug.get(p) ?? null);
        const t = Number(e?.at);
        return id ? { id, at: Number.isFinite(t) && t > 0 && t <= now + 60_000 ? t : now } : null;
      })
      .filter((x): x is { id: string; at: number } => !!x);
  const searched = (Array.isArray(a.searched) ? a.searched : [])
    .slice(0, 10)
    .filter((t): t is string => typeof t === "string")
    .map(t => t.trim().slice(0, 60))
    .filter(t => t.length >= 2)
    // Newest first, with no timestamps: space them a day apart so older ones fade.
    .map((q, i) => ({ q, at: now - i * 86_400_000 }));
  return { viewed: resolve(a.viewed, 50), carted: resolve(a.carted, 30), wishlisted: [], purchased: [], searched };
}

function merge(a: Signals, b: Signals): Signals {
  return {
    viewed: [...a.viewed, ...b.viewed],
    wishlisted: [...a.wishlisted, ...b.wishlisted],
    carted: [...a.carted, ...b.carted],
    purchased: [...a.purchased, ...b.purchased],
    searched: [...a.searched, ...b.searched]
  };
}

/**
 * Which of these products can reach the pincode. Decided per seller pickup
 * pincode (a marketplace ships from each seller's door), one Ekart route check
 * each, cached by lib/ekart. A check that fails or times out keeps the
 * product: an Ekart outage must not empty the storefront.
 */
async function deliverable(
  ids: string[],
  pincode: string,
  catalog: Catalog
): Promise<{ allowed: Set<string>; unserviceable: boolean }> {
  const all = new Set(ids);
  if (!isEkartConfigured()) return { allowed: all, unserviceable: false };
  const pin = await pincodeServiceability(pincode);
  if (pin.ok && !pin.data.serviceable) return { allowed: new Set(), unserviceable: true };

  const pickups = new Map<string, string[]>();
  for (const id of ids) {
    const seller = catalog.sellerOf[id];
    const pickup = (seller && catalog.pickupBySeller[seller]) || "";
    pickups.set(pickup, [...(pickups.get(pickup) ?? []), id]);
  }
  const verdicts = await Promise.all(
    [...pickups.keys()].map(pickup =>
      Promise.race([
        getCourierRates({
          pickupPincode: pickup || undefined,
          deliveryPincode: pincode,
          weightKg: 0.5,
          length_cm: 20,
          width_cm: 15,
          height_cm: 10,
          invoiceAmount: 500
        }).then(r => (r.ok ? "yes" : r.reason === "not_serviceable" ? "no" : "unknown")),
        new Promise<"unknown">(resolve => setTimeout(() => resolve("unknown"), ROUTE_CHECK_TIMEOUT_MS))
      ]).then(v => [pickup, v] as const)
    )
  );
  const allowed = new Set<string>();
  for (const [pickup, v] of verdicts) if (v !== "no") for (const id of pickups.get(pickup) ?? []) allowed.add(id);
  return { allowed, unserviceable: false };
}

/** One page from a ranked list, starting at `from`: live, in stock, deliverable. */
export async function feedPage(
  candidates: string[],
  pincode: string | null
): Promise<{ items: Product[]; consumed: number; unserviceable: boolean }> {
  const scan = candidates.slice(0, PAGE_SCAN);
  let pool = scan;
  let unserviceable = false;
  if (pincode && isValidPincode(pincode)) {
    const catalog = await getRankingCatalog();
    const d = await deliverable(scan, pincode, catalog);
    unserviceable = d.unserviceable;
    pool = scan.filter(id => d.allowed.has(id));
  }
  const cards = await getProductsByIds(pool);
  const items = cards.slice(0, FEED_PAGE_SIZE);
  // How far into the candidates this page reached, so the next page starts after it.
  const last = items.length === FEED_PAGE_SIZE ? scan.indexOf(items[items.length - 1].id) + 1 : scan.length;
  return { items, consumed: Math.max(1, last), unserviceable };
}

export type HomeFeed =
  | { off: true }
  | {
      off: false;
      personalized: boolean;
      ids: string[];
      items: Product[];
      consumed: number;
      pincode: string | null;
      unserviceable: boolean;
    };

/**
 * "You may also like" under a product page (lib/recommendations rankRelated):
 * products like this one first, then the shopper's own feed, as one fixed id
 * list the page scrolls through with feedPage. Relatedness is about the
 * product, not the person, so it works with personalisation off — only the
 * continuation after the related block then uses the standard order.
 */
export async function buildRelatedFeed(input: {
  productId: string;
  exclude: string[];
  userId: string | null;
  device: unknown;
  pincode: string | null;
  seed: string;
  deviceOff: boolean;
}): Promise<{ ids: string[]; related: number; items: Product[]; consumed: number; pincode: string | null }> {
  const catalog = await getRankingCatalog();
  let signals = input.deviceOff ? EMPTY_SIGNALS : deviceSignals(input.device, catalog.items);
  let pincode = input.pincode && isValidPincode(input.pincode) ? input.pincode : null;
  if (input.userId && !input.deviceOff) {
    const acct = await accountSignals(input.userId);
    signals = acct.enabled ? merge(signals, acct.signals) : EMPTY_SIGNALS;
    pincode ??= acct.pincode && isValidPincode(acct.pincode) ? acct.pincode : null;
  }
  // Siblings arrive as ids (website) or slugs (app).
  const idBySlug = new Map(catalog.items.map(p => [p.slug, p.id]));
  const exclude = input.exclude.map(x => idBySlug.get(x) ?? x);
  const { ids, related } = rankRelated(catalog.items, input.productId, signals, {
    seed: input.seed.slice(0, 64),
    exclude
  });
  const ranked = ids.slice(0, MAX_IDS);
  const page = await feedPage(ranked, pincode);
  return { ids: ranked, related, items: page.items, consumed: page.consumed, pincode };
}

export async function buildHomeFeed(input: {
  userId: string | null;
  device: unknown;
  pincode: string | null;
  seed: string;
  deviceOff: boolean;
}): Promise<HomeFeed> {
  if (input.deviceOff) return { off: true };
  const catalog = await getRankingCatalog();
  let signals = deviceSignals(input.device, catalog.items);
  let pincode = input.pincode && isValidPincode(input.pincode) ? input.pincode : null;
  if (input.userId) {
    const acct = await accountSignals(input.userId);
    if (!acct.enabled) return { off: true };
    signals = merge(signals, acct.signals);
    pincode ??= acct.pincode && isValidPincode(acct.pincode) ? acct.pincode : null;
  }
  const { ids, personalized } = rankFeed(catalog.items, signals, { seed: input.seed.slice(0, 64) });
  const ranked = ids.slice(0, MAX_IDS);
  const page = await feedPage(ranked, pincode);
  return { off: false, personalized, ids: ranked, items: page.items, consumed: page.consumed, pincode, unserviceable: page.unserviceable };
}
