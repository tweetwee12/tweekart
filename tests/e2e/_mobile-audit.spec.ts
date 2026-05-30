import { test, type Page } from "@playwright/test";
import { loginAs, type RoleKey } from "./helpers/auth";

// Diagnostic-only: render representative pages at a phone viewport and report
// any element wider than the viewport (the cause of "desktop layout shrunk").
// Run: npx playwright test _mobile-audit --project=chromium-mobile

type Target = { role: RoleKey | null; path: string };

const TARGETS: Target[] = [
  { role: null, path: "/" },
  { role: null, path: "/products" },
  { role: "customer", path: "/account/orders" },
  { role: "seller", path: "/seller/dashboard" },
  { role: "seller", path: "/seller/products" },
  { role: "seller", path: "/seller/orders" },
  { role: "agent", path: "/agent/dashboard" },
  { role: "agent", path: "/agent/sellers" },
  { role: "admin", path: "/admin" },
  { role: "admin", path: "/admin/orders" },
  { role: "admin", path: "/admin/products" },
  { role: "admin", path: "/admin/users" },
  { role: "b2b", path: "/b2b/dashboard" },
  { role: "b2b", path: "/b2b/orders" }
];

async function audit(page: Page) {
  return page.evaluate(() => {
    const docW = document.documentElement.clientWidth;
    const scrollW = document.documentElement.scrollWidth;
    const offenders: { tag: string; cls: string; w: number; right: number }[] = [];
    document.querySelectorAll<HTMLElement>("body *").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      // Element extends past the right edge of the viewport.
      if (r.right > docW + 1) {
        offenders.push({
          tag: el.tagName.toLowerCase(),
          cls: (el.className || "").toString().slice(0, 90),
          w: Math.round(r.width),
          right: Math.round(r.right)
        });
      }
    });
    offenders.sort((a, b) => b.right - a.right);
    return { docW, scrollW, overflow: scrollW > docW + 1, offenders: offenders.slice(0, 8) };
  });
}

for (const t of TARGETS) {
  const name = t.path === "/" ? "home" : t.path.replace(/^\//, "").replace(/\//g, "-");
  test(`mobile audit: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    if (t.role) await loginAs(page, t.role);
    const resp = await page.goto(t.path, { waitUntil: "domcontentloaded" }).catch(() => null);
    await page.waitForTimeout(1200);
    const finalUrl = page.url();
    const result = await audit(page);
    await page.screenshot({ path: `playwright/mobile-audit/${name}.png`, fullPage: true });
    // eslint-disable-next-line no-console
    console.log(
      `\n=== ${t.path} (status ${resp?.status() ?? "?"}, url ${finalUrl})\n` +
        `   viewport=${result.docW} scrollWidth=${result.scrollW} OVERFLOW=${result.overflow}\n` +
        result.offenders
          .map((o) => `   • <${o.tag} class="${o.cls}"> w=${o.w} right=${o.right}`)
          .join("\n")
    );
  });
}
