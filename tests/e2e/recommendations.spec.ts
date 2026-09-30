import { test, expect } from "@playwright/test";
import { EMPTY_SIGNALS, coldStartOrder, rankFeed, rankRelated, type RankItem } from "@/lib/recommendations";

// Pure: the homepage feed ranking (lib/recommendations.ts, migration 092).

const now = Date.parse("2026-09-30T00:00:00Z");
const day = 86_400_000;

function item(id: string, over: Partial<RankItem> = {}): RankItem {
  return {
    id,
    slug: id,
    category_id: "c-misc",
    brand_id: null,
    price: 500,
    created_at: now - 200 * day,
    rating_avg: 0,
    rating_count: 0,
    text: id,
    views: 0,
    units: 0,
    ...over
  };
}

// 10 kurtas (clothing, ~₹800), 10 plants (~₹300), 10 phones (~₹15,000).
const catalog: RankItem[] = [
  ...Array.from({ length: 10 }, (_, i) => item(`kurta-${i}`, { category_id: "c-clothing", price: 700 + i * 20, text: `cotton kurta ${i} clothing` })),
  ...Array.from({ length: 10 }, (_, i) => item(`plant-${i}`, { category_id: "c-plants", price: 250 + i * 10, text: `money plant ${i} plants` })),
  ...Array.from({ length: 10 }, (_, i) => item(`phone-${i}`, { category_id: "c-phones", price: 14000 + i * 500, text: `smartphone ${i} phones`, units: 20 - i }))
];

test("every product appears exactly once", () => {
  for (const signals of [EMPTY_SIGNALS, { ...EMPTY_SIGNALS, viewed: [{ id: "kurta-1", at: now }] }]) {
    const { ids } = rankFeed(catalog, signals, { seed: "s", now });
    expect(ids.length).toBe(catalog.length);
    expect(new Set(ids).size).toBe(catalog.length);
  }
});

test("new visitors get popular and new arrivals mixed", () => {
  const fresh = item("brand-new", { created_at: now - day });
  const { ids, personalized } = rankFeed([...catalog, fresh], EMPTY_SIGNALS, { seed: "s", now });
  expect(personalized).toBe(false);
  expect(ids.slice(0, 2)).toEqual(["phone-0", "phone-1"]); // best sellers first
  expect(ids.slice(0, 3)).toContain("brand-new"); // then the newest arrival
});

test("the same seed gives the same order; the cold order does not depend on the clock", () => {
  expect(coldStartOrder(catalog, "a")).toEqual(coldStartOrder(catalog, "a"));
  const a = rankFeed(catalog, { ...EMPTY_SIGNALS, viewed: [{ id: "plant-2", at: now }] }, { seed: "x", now });
  const b = rankFeed(catalog, { ...EMPTY_SIGNALS, viewed: [{ id: "plant-2", at: now }] }, { seed: "x", now });
  expect(a.ids).toEqual(b.ids);
});

test("views and cart adds pull their category and price range up", () => {
  const signals = {
    ...EMPTY_SIGNALS,
    viewed: [{ id: "plant-1", at: now - day }, { id: "plant-3", at: now - day }],
    carted: [{ id: "plant-5", at: now }]
  };
  const { ids, personalized } = rankFeed(catalog, signals, { seed: "s", now });
  expect(personalized).toBe(true);
  const firstFive = ids.slice(0, 5);
  expect(firstFive.filter(id => id.startsWith("plant-")).length).toBeGreaterThanOrEqual(3);
  // The expensive phones, far outside the price range, do not lead.
  expect(ids[0].startsWith("phone-")).toBe(false);
});

test("searches count: 'kurta' brings kurtas forward", () => {
  const { ids } = rankFeed(catalog, { ...EMPTY_SIGNALS, searched: [{ q: "kurta", at: now }, { q: "cotton kurta", at: now }] }, { seed: "s", now });
  expect(ids[0].startsWith("kurta-")).toBe(true);
});

test("something already bought sinks below its neighbours", () => {
  const signals = { ...EMPTY_SIGNALS, purchased: [{ id: "kurta-4", at: now - day }], viewed: [{ id: "kurta-1", at: now }] };
  const { ids } = rankFeed(catalog, signals, { seed: "s", now });
  const kurtas = ids.filter(id => id.startsWith("kurta-"));
  expect(kurtas.indexOf("kurta-4")).toBe(kurtas.length - 1);
});

test("related: same kind of product first, never itself or its variants, then everything else once", () => {
  const { ids, related } = rankRelated(catalog, "kurta-3", EMPTY_SIGNALS, { seed: "s", now, exclude: ["kurta-4"] });
  expect(ids).not.toContain("kurta-3");
  expect(ids).not.toContain("kurta-4");
  expect(related).toBe(8); // the other kurtas
  expect(ids.slice(0, related).every(id => id.startsWith("kurta-"))).toBe(true);
  // Closest price first: kurta-2 and kurta-5 (±₹20..40) before kurta-9 (+₹120).
  expect(ids.indexOf("kurta-2")).toBeLessThan(ids.indexOf("kurta-9"));
  // The scroll continues through the whole catalogue with no repeats.
  expect(ids.length).toBe(catalog.length - 2);
  expect(new Set(ids).size).toBe(ids.length);
});

test("no long runs of one category, and exploration slots appear", () => {
  const signals = { ...EMPTY_SIGNALS, carted: Array.from({ length: 5 }, (_, i) => ({ id: `kurta-${i}`, at: now })) };
  const { ids } = rankFeed(catalog, signals, { seed: "s", now });
  let run = 1;
  let longest = 1;
  for (let i = 1; i < 12; i++) {
    run = ids[i].split("-")[0] === ids[i - 1].split("-")[0] ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  expect(longest).toBeLessThanOrEqual(5);
  expect(ids.slice(0, 12).some(id => !id.startsWith("kurta-"))).toBe(true);
});
