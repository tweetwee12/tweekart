import { chromium } from "@playwright/test";

const BASE = "https://tweekart.com";
const TEST_PHONE = "+919000000001";

const b = await chromium.launch();
const page = await b.newPage();
const consoleErrs = [];
page.on("console", m => { if (m.type() === "error") consoleErrs.push(m.text().slice(0, 200)); });

// 1) Log in as the seeded customer.
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.locator('input[type="email"]').fill("customer@tweekart.test");
await page.locator('input[type="password"]').fill("tweekart123");
await page.getByRole("button", { name: /^sign in$/i }).click();
await page.waitForURL(u => !/\/login/.test(u.toString()), { timeout: 20000 }).catch(() => {});
console.log("1) login -> url:", page.url());

// 2) Server route: bad token must return invalid_token (proves route + admin SDK init, NOT a 500).
const r = await page.request.post(`${BASE}/api/checkout/phone/verify`, {
  data: { idToken: "not-a-real-token", phone: TEST_PHONE }
});
console.log("2) /api/checkout/phone/verify status:", r.status(), "body:", (await r.text()).slice(0, 200));

// 3) Client Firebase phone-auth probe from the tweekart.com origin.
const probe = await page.evaluate(async (phone) => {
  try {
    const appMod = await import("https://www.gstatic.com/firebasejs/12.15.0/firebase-app.js");
    const authMod = await import("https://www.gstatic.com/firebasejs/12.15.0/firebase-auth.js");
    const app = appMod.initializeApp({
      apiKey: "AIzaSyDv5Z8AHsznNld3DRDIw1SFLuFZO6x1580",
      authDomain: "tweekart-se26.firebaseapp.com",
      projectId: "tweekart-se26",
      storageBucket: "tweekart-se26.firebasestorage.app",
      messagingSenderId: "960046113672",
      appId: "1:960046113672:web:82c752ac2be38d704bd03d"
    });
    const auth = authMod.getAuth(app);
    const div = document.createElement("div");
    div.id = "rc-probe";
    document.body.appendChild(div);
    const verifier = new authMod.RecaptchaVerifier(auth, div, { size: "invisible" });
    await authMod.signInWithPhoneNumber(auth, phone, verifier);
    return { ok: true };
  } catch (e) {
    return { ok: false, code: e?.code ?? null, message: String(e?.message ?? e).slice(0, 240) };
  }
}, TEST_PHONE);
console.log("3) firebase phone-auth probe:", JSON.stringify(probe));
console.log("console errors:", JSON.stringify(consoleErrs.slice(0, 6)));
await b.close();
