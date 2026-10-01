import { test, expect, type APIRequestContext } from "@playwright/test";

// Search by photo (features/image-search, migration 095). Needs the inference
// service running and IMAGE_SEARCH_ENABLED=1 for the dev server; otherwise the
// API answers 503 "disabled"/"service_unavailable" and these tests skip.

async function available(request: APIRequestContext): Promise<boolean> {
  const r = await request.post("/api/search/photo", { multipart: { format: "cards" } });
  return r.status() !== 503;
}

async function catalogueImage(request: APIRequestContext): Promise<{ id: string; bytes: Buffer }> {
  const list = await (await request.get("/api/products?pageSize=20&sort=new")).json();
  for (const p of list.items as Array<{ id: string; images: string[] }>) {
    if (!p.images?.[0]) continue;
    const r = await request.get(p.images[0]);
    if (r.ok()) return { id: p.id, bytes: await r.body() };
  }
  throw new Error("no catalogue image reachable");
}

test.describe("search by photo API", () => {
  test.beforeEach(async ({ request }) => {
    test.skip(!(await available(request)), "image search not configured on this server");
  });

  test("refuses a request with no photo", async ({ request }) => {
    const r = await request.post("/api/search/photo", { multipart: { category: "x" } });
    expect(r.status()).toBe(400);
    expect((await r.json()).reason).toBe("bad_request");
  });

  test("refuses files that are not images, whatever they are called", async ({ request }) => {
    const r = await request.post("/api/search/photo", {
      multipart: { image: { name: "photo.jpg", mimeType: "image/jpeg", buffer: Buffer.from("%PDF-1.7 definitely not a jpeg") } }
    });
    expect(r.status()).toBe(415);
    expect((await r.json()).reason).toBe("bad_image");
  });

  test("refuses oversized uploads", async ({ request }) => {
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(7 * 1024 * 1024, 1)]);
    const r = await request.post("/api/search/photo", { multipart: { image: { name: "big.jpg", mimeType: "image/jpeg", buffer: big } } });
    expect(r.status()).toBe(413);
  });

  test("a catalogue photo returns similar live products, the product itself near the top, no scores", async ({ request }) => {
    const { id, bytes } = await catalogueImage(request);
    const r = await request.post("/api/search/photo", { multipart: { image: { name: "p.jpg", mimeType: "image/jpeg", buffer: bytes } } });
    expect(r.ok()).toBeTruthy();
    const body = await r.json();
    expect(body.ok).toBe(true);
    const ids: string[] = body.ids;
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.slice(0, 10)).toContain(id);
    for (const p of body.items) {
      expect(p.stock).toBeGreaterThan(0);
      expect(p).not.toHaveProperty("similarity");
    }
    expect(JSON.stringify(body)).not.toMatch(/similarity|confidence|percent/i);

    // Paging through the fixed list never repeats a product.
    const page2 = await (await request.post("/api/feed/products", { data: { ids: ids.slice(body.consumed, body.consumed + 150) } })).json();
    const shown = new Set(body.items.map((p: { id: string }) => p.id));
    for (const p of page2.items) expect(shown.has(p.id)).toBe(false);
  });

  test("filters narrow the results", async ({ request }) => {
    const { bytes } = await catalogueImage(request);
    const r = await request.post("/api/search/photo", {
      multipart: { image: { name: "p.jpg", mimeType: "image/jpeg", buffer: bytes }, price_max: "300" }
    });
    const body = await r.json();
    expect(body.ok).toBe(true);
    for (const p of body.items) expect(p.price).toBeLessThanOrEqual(300);
  });
});
