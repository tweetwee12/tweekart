/**
 * Ranking for the homepage product grid (features/recommendations).
 *
 * Pure — takes the live catalogue and one shopper's signals, returns every
 * product id in the order that shopper should see them. No I/O, so it is
 * tested without a server (tests/e2e/recommendations.spec.ts).
 *
 * New visitor (no signals): popular and new arrivals interleaved, two popular
 * then one new, so the grid is neither a best-seller wall nor just "latest".
 *
 * Returning shopper: each product is scored on
 *   category affinity 0.40 · search match 0.20 · price fit 0.15 ·
 *   brand affinity 0.10 · popularity 0.10 · freshness 0.05
 * from views (×1), wishlist (×2), cart adds (×3) and purchases (×4), each
 * fading with a two-week half-life. Things already bought sink; the same
 * category never runs more than a few cards in a row; every sixth slot goes to
 * a popular or new product outside the shopper's usual taste, so the feed
 * does not narrow into a tunnel.
 *
 * Categories and price only — nothing is inferred about the person.
 */

export type RankItem = {
  id: string;
  slug: string;
  category_id: string | null;
  brand_id: string | null;
  price: number;
  /** epoch ms */
  created_at: number;
  rating_avg: number;
  rating_count: number;
  /** product name + brand + category, lower case — what searches are matched against */
  text: string;
  views: number;
  units: number;
};

export type Signal = { id: string; at: number };

export type Signals = {
  viewed: Signal[];
  wishlisted: Signal[];
  carted: Signal[];
  purchased: Signal[];
  /** search terms, newest first */
  searched: Array<{ q: string; at: number }>;
};

export const EMPTY_SIGNALS: Signals = { viewed: [], wishlisted: [], carted: [], purchased: [], searched: [] };

const DAY = 86_400_000;
const HALF_LIFE_DAYS = 14;
const WEIGHT = { viewed: 1, wishlisted: 2, carted: 3, purchased: 4 } as const;
const EXPLORE_EVERY = 6;
const SAME_CATEGORY_WINDOW = 4;
const SAME_CATEGORY_PENALTY = 0.55;
/** How many categories' best products compete for each slot. */
const PICK_CATEGORIES = 40;

/** 0..1, deterministic per (seed, id): the same shopper sees a stable order within a session. */
function jitter(seed: string, id: string): number {
  let h = 2166136261;
  const s = seed + id;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}

const decay = (at: number, now: number) => Math.pow(0.5, Math.max(0, now - at) / DAY / HALF_LIFE_DAYS);

function popularity(p: RankItem): number {
  // Units sold count five views; a well-rated, much-reviewed product gets a nudge.
  return Math.log1p(p.units * 5 + p.views + Math.min(p.rating_count, 50) * p.rating_avg * 0.2);
}

/** Popular and new arrivals, interleaved 2:1, no repeats. */
export function coldStartOrder(items: RankItem[], seed = ""): string[] {
  const popular = [...items].sort((a, b) => popularity(b) - popularity(a) || jitter(seed, a.id) - jitter(seed, b.id));
  const fresh = [...items].sort((a, b) => b.created_at - a.created_at);
  const out: string[] = [];
  const seen = new Set<string>();
  let pi = 0;
  let ni = 0;
  const take = (list: RankItem[], i: number): [string | null, number] => {
    while (i < list.length && seen.has(list[i].id)) i++;
    return i < list.length ? [list[i].id, i + 1] : [null, i];
  };
  while (out.length < items.length) {
    for (const src of ["p", "p", "n"] as const) {
      let id: string | null;
      if (src === "p") [id, pi] = take(popular, pi);
      else [id, ni] = take(fresh, ni);
      // One list ran dry: fall back to the other.
      if (!id) [id, pi] = take(popular, pi);
      if (!id) [id, ni] = take(fresh, ni);
      if (!id) break;
      seen.add(id);
      out.push(id);
    }
    if (pi >= popular.length && ni >= fresh.length) break;
  }
  return out;
}

/** How much evidence there is about this shopper; below 1 the cold-start order is used. */
export function signalStrength(s: Signals, now = Date.now()): number {
  let total = 0;
  for (const k of ["viewed", "wishlisted", "carted", "purchased"] as const) {
    for (const e of s[k]) total += WEIGHT[k] * decay(e.at, now);
  }
  for (const t of s.searched) total += 0.5 * decay(t.at, now);
  return total;
}

function tokens(q: string): string[] {
  return q
    .toLowerCase()
    .split(/[^a-z0-9ऀ-ॿঀ-৿]+/)
    .filter(t => t.length >= 2)
    .slice(0, 6);
}

export function rankFeed(
  items: RankItem[],
  signals: Signals,
  opts: { seed?: string; now?: number } = {}
): { ids: string[]; personalized: boolean } {
  const seed = opts.seed ?? "";
  const now = opts.now ?? Date.now();
  const cold = coldStartOrder(items, seed);
  if (items.length === 0 || signalStrength(signals, now) < 1) return { ids: cold, personalized: false };

  const byId = new Map(items.map(p => [p.id, p]));

  // Affinities from what the shopper engaged with.
  const cat = new Map<string, number>();
  const brand = new Map<string, number>();
  let priceW = 0;
  let priceSum = 0;
  let priceSq = 0;
  const purchased = new Set<string>();
  const carted = new Set<string>();
  for (const k of ["viewed", "wishlisted", "carted", "purchased"] as const) {
    for (const e of signals[k]) {
      const p = byId.get(e.id);
      if (k === "purchased") purchased.add(e.id);
      if (k === "carted") carted.add(e.id);
      if (!p) continue; // no longer live: its category and price are not in the catalogue we have
      const w = WEIGHT[k] * decay(e.at, now);
      if (p.category_id) cat.set(p.category_id, (cat.get(p.category_id) ?? 0) + w);
      if (p.brand_id) brand.set(p.brand_id, (brand.get(p.brand_id) ?? 0) + w);
      if (p.price > 0) {
        const lp = Math.log(p.price);
        priceW += w;
        priceSum += w * lp;
        priceSq += w * lp * lp;
      }
    }
  }
  const maxCat = Math.max(0, ...cat.values());
  const maxBrand = Math.max(0, ...brand.values());
  const mu = priceW > 0 ? priceSum / priceW : null;
  const sd = priceW > 0 && mu != null ? Math.max(0.35, Math.sqrt(Math.max(0, priceSq / priceW - mu * mu))) : 1;

  const termWeights = new Map<string, number>();
  for (const t of signals.searched) {
    const w = decay(t.at, now);
    for (const tok of tokens(t.q)) termWeights.set(tok, (termWeights.get(tok) ?? 0) + w);
  }
  const termTotal = [...termWeights.values()].reduce((a, b) => a + b, 0);

  const maxPop = Math.max(1e-9, ...items.map(popularity));

  const scored = items.map(p => {
    const catS = p.category_id && maxCat > 0 ? (cat.get(p.category_id) ?? 0) / maxCat : 0;
    const brandS = p.brand_id && maxBrand > 0 ? (brand.get(p.brand_id) ?? 0) / maxBrand : 0;
    let searchS = 0;
    if (termTotal > 0) {
      for (const [tok, w] of termWeights) if (p.text.includes(tok)) searchS += w;
      searchS /= termTotal;
    }
    const priceS = mu != null && p.price > 0 ? Math.exp(-((Math.log(p.price) - mu) ** 2) / (2 * sd * sd)) : 0.5;
    const popS = popularity(p) / maxPop;
    const ageDays = (now - p.created_at) / DAY;
    const freshS = ageDays < 30 ? 1 - ageDays / 30 : 0;

    let s = 0.4 * catS + 0.2 * searchS + 0.15 * priceS + 0.1 * brandS + 0.1 * popS + 0.05 * freshS;
    if (purchased.has(p.id)) s *= 0.2; // they have it
    else if (carted.has(p.id)) s *= 0.6; // already on its way to checkout
    s += 0.02 * jitter(seed, p.id);
    return { p, s, taste: catS + searchS };
  });
  scored.sort((a, b) => b.s - a.s);

  // Greedy re-rank for variety, with regular exploration slots.
  const remaining = scored.slice();
  const out: string[] = [];
  const taken = new Set<string>();
  const recentCats: Array<string | null> = [];
  let coldIdx = 0;
  while (remaining.length > 0) {
    if (out.length > 0 && (out.length + 1) % EXPLORE_EVERY === 0) {
      // Exploration: next cold-start product the shopper has shown no taste for.
      while (coldIdx < cold.length) {
        const id = cold[coldIdx++];
        const r = remaining.findIndex(x => x.p.id === id);
        if (r >= 0 && remaining[r].taste === 0) {
          const [pick] = remaining.splice(r, 1);
          out.push(pick.p.id);
          taken.add(pick.p.id);
          recentCats.push(pick.p.category_id);
          break;
        }
      }
      if (out.length % EXPLORE_EVERY === 0) continue;
    }
    // Compare the best remaining product of each category (the list is sorted,
    // so the first one seen per category is its best) — comparing only the top
    // few would, for a shopper deep in one category, compare nothing but that
    // category and never let another through.
    let best = 0;
    let bestScore = -Infinity;
    const cats = new Set<string | null>();
    for (let i = 0; i < remaining.length && cats.size < PICK_CATEGORIES; i++) {
      const c = remaining[i].p.category_id;
      if (cats.has(c)) continue;
      cats.add(c);
      const repeats = recentCats.slice(-SAME_CATEGORY_WINDOW).filter(x => x === c && c != null).length;
      const adj = remaining[i].s * Math.pow(SAME_CATEGORY_PENALTY, repeats);
      if (adj > bestScore) {
        bestScore = adj;
        best = i;
      }
    }
    const [pick] = remaining.splice(best, 1);
    if (taken.has(pick.p.id)) continue;
    out.push(pick.p.id);
    taken.add(pick.p.id);
    recentCats.push(pick.p.category_id);
  }
  return { ids: out, personalized: true };
}

const STOP = new Set(["the", "and", "for", "with", "pack", "set", "new", "of", "in", "to", "by", "cm", "ml", "pcs", "piece", "pieces"]);
/** Most products shown as "related" before the list continues into the shopper's general feed. */
const RELATED_MAX = 40;

/**
 * "You may also like" under a product page: products like `anchorId`, best
 * first — same category 0.45, close price 0.20, shared name words 0.15, same
 * brand 0.10, popularity 0.10 — then the rest of the catalogue in the
 * shopper's own order (rankFeed), so the scroll never runs dry and never
 * repeats. `exclude` is the product's own variation siblings.
 */
export function rankRelated(
  items: RankItem[],
  anchorId: string,
  signals: Signals,
  opts: { seed?: string; now?: number; exclude?: string[] } = {}
): { ids: string[]; related: number } {
  const anchor = items.find(p => p.id === anchorId);
  const skip = new Set([anchorId, ...(opts.exclude ?? [])]);
  const pool = items.filter(p => !skip.has(p.id));
  const rest = rankFeed(pool, signals, opts).ids;
  if (!anchor) return { ids: rest, related: 0 };

  const words = tokens(anchor.text.replace(/\s+/g, " ")).filter(w => w.length >= 3 && !STOP.has(w));
  const maxPop = Math.max(1e-9, ...pool.map(popularity));
  const seed = opts.seed ?? "";
  const scored = pool
    .map(p => {
      const sameCat = anchor.category_id != null && p.category_id === anchor.category_id ? 1 : 0;
      const sameBrand = anchor.brand_id != null && p.brand_id === anchor.brand_id ? 1 : 0;
      const priceS = anchor.price > 0 && p.price > 0 ? Math.exp(-(Math.log(p.price / anchor.price) ** 2) / (2 * 0.5 * 0.5)) : 0;
      const textS = words.length ? words.filter(w => p.text.includes(w)).length / words.length : 0;
      const s = 0.45 * sameCat + 0.2 * priceS + 0.15 * textS + 0.1 * sameBrand + 0.1 * (popularity(p) / maxPop) + 0.02 * jitter(seed, p.id);
      // Only genuinely related products: same category, or clearly the same kind of thing by name.
      return { id: p.id, s, related: sameCat === 1 || textS >= 0.34 };
    })
    .filter(x => x.related)
    .sort((a, b) => b.s - a.s)
    .slice(0, RELATED_MAX);

  const head = scored.map(x => x.id);
  const seen = new Set(head);
  return { ids: [...head, ...rest.filter(id => !seen.has(id))], related: head.length };
}
