import { expect, test } from "@playwright/test";

/**
 * The travelling orange beam on the desktop search bar (.tk-search-glow in
 * app/globals.css).
 *
 * The direction is the part worth pinning. The beam is an oversized gradient
 * slid behind a ring-shaped mask, and `background-position` maps to screen
 * position INVERSELY: a larger percentage puts the lit band further LEFT
 * (verified visually — 25% lights the right cap, 75% the left). So a beam that
 * travels left to right is one whose background-position DECREASES. Flip the
 * keyframe and this test is what catches it.
 */

const SEARCH = "form[role='search']";

test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 400 } });

  test("the beam runs, and travels left to right", async ({ page }) => {
    await page.goto("/");
    const form = page.locator(SEARCH).first();
    await expect(form).toBeVisible();
    await expect(form).toHaveClass(/tk-search-glow/);

    // Both layers (crisp line + blurred halo) are animating.
    const running = await page.evaluate(sel => {
      const f = document.querySelector(sel) as HTMLElement;
      return f
        .getAnimations({ subtree: true })
        .filter(a => (a as unknown as { animationName?: string }).animationName === "tk-search-sweep").length;
    }, SEARCH);
    expect(running).toBe(2);

    // Sample the animated value; ignore the wrap from 0% back to 100%.
    const samples = await page.evaluate(async sel => {
      const f = document.querySelector(sel) as HTMLElement;
      const out: number[] = [];
      for (let i = 0; i < 6; i++) {
        out.push(parseFloat(getComputedStyle(f, "::before").backgroundPosition));
        await new Promise(r => setTimeout(r, 250));
      }
      return out;
    }, SEARCH);

    const steps = samples.slice(1).map((v, i) => v - samples[i]);
    const descending = steps.filter(d => d < 0).length;
    // Every step but at most one (the cycle wrap) must decrease.
    expect(descending).toBeGreaterThanOrEqual(steps.length - 1);
  });

  test("the beam does not intercept clicks on the input", async ({ page }) => {
    await page.goto("/");
    // Typing has to work with the ring painted over the border.
    await page.getByRole("combobox", { name: /search products/i }).fill("kurti");
    await expect(page.getByRole("combobox", { name: /search products/i })).toHaveValue("kurti");
  });
});

test.describe("reduced motion", () => {
  test.use({ viewport: { width: 1280, height: 400 } });

  test("the beam is dropped entirely", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator(SEARCH).first()).toBeVisible();
    const display = await page.evaluate(
      sel => getComputedStyle(document.querySelector(sel) as HTMLElement, "::before").display,
      SEARCH
    );
    expect(display).toBe("none");
  });
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test("no beam below the md breakpoint", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(SEARCH).first()).toBeVisible();
    const count = await page.evaluate(sel => {
      const f = document.querySelector(sel) as HTMLElement;
      return f
        .getAnimations({ subtree: true })
        .filter(a => (a as unknown as { animationName?: string }).animationName === "tk-search-sweep").length;
    }, SEARCH);
    expect(count).toBe(0);
  });
});
