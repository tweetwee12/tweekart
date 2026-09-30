/**
 * On-device shopping activity for the personalised homepage grid (092).
 *
 * Browser only. Recent product views and cart adds are kept in this browser's
 * localStorage and sent with the homepage feed request, which uses them for
 * that one ranking and stores nothing. Recent searches are the search box's own
 * list (tk_recent_searches), read, not copied.
 *
 * The switch: "tk_personalize" = "off" turns it all off — nothing is recorded
 * and nothing is sent. With no explicit choice, a browser sending Global
 * Privacy Control is treated as off.
 */

const ACTIVITY_KEY = "tk_activity_v1";
const PREF_KEY = "tk_personalize";
const SEARCH_KEY = "tk_recent_searches";
const SEED_KEY = "tk_feed_seed";
const MAX_VIEWED = 50;
const MAX_CARTED = 30;
const MAX_AGE_MS = 90 * 86_400_000;

type Entry = { p: string; at: number };
type Activity = { viewed: Entry[]; carted: Entry[] };

function read(): Activity {
  try {
    const raw = JSON.parse(localStorage.getItem(ACTIVITY_KEY) ?? "{}") as Partial<Activity>;
    const fresh = (list: unknown) =>
      (Array.isArray(list) ? list : []).filter(
        (e): e is Entry => typeof e?.p === "string" && typeof e?.at === "number" && Date.now() - e.at < MAX_AGE_MS
      );
    return { viewed: fresh(raw.viewed), carted: fresh(raw.carted) };
  } catch {
    return { viewed: [], carted: [] };
  }
}

function write(a: Activity) {
  try {
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(a));
  } catch {}
}

/** The shopper's choice: true/false if they made one, null if not. */
export function personalizationChoice(): boolean | null {
  try {
    const v = localStorage.getItem(PREF_KEY);
    return v === "on" ? true : v === "off" ? false : null;
  } catch {
    return null;
  }
}

export function isPersonalizationOn(): boolean {
  const choice = personalizationChoice();
  if (choice !== null) return choice;
  const gpc = typeof navigator !== "undefined" && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl;
  return !gpc;
}

export function setPersonalization(on: boolean) {
  try {
    localStorage.setItem(PREF_KEY, on ? "on" : "off");
  } catch {}
  if (!on) clearActivity();
}

function push(kind: keyof Activity, p: string, cap: number) {
  if (!p || !isPersonalizationOn()) return;
  const a = read();
  a[kind] = [{ p, at: Date.now() }, ...a[kind].filter(e => e.p !== p)].slice(0, cap);
  write(a);
}

/** A product page was opened (slug or id). */
export function recordView(product: string) {
  push("viewed", product, MAX_VIEWED);
}

/** A product went into the cart (id). */
export function recordCartAdd(productId: string) {
  push("carted", productId, MAX_CARTED);
}

/** What goes with the feed request; empty when personalisation is off. */
export function activityForFeed(): { viewed: Entry[]; carted: Entry[]; searched: string[] } {
  if (!isPersonalizationOn()) return { viewed: [], carted: [], searched: [] };
  let searched: string[] = [];
  try {
    const s = JSON.parse(localStorage.getItem(SEARCH_KEY) ?? "[]");
    if (Array.isArray(s)) searched = s.filter((t): t is string => typeof t === "string").slice(0, 10);
  } catch {}
  return { ...read(), searched };
}

/** Forget this device's activity (views, cart adds and recent searches). */
export function clearActivity() {
  try {
    localStorage.removeItem(ACTIVITY_KEY);
    localStorage.removeItem(SEARCH_KEY);
  } catch {}
}

/** Stable for the browser session, so the grid order holds across reloads and back-navigation. */
export function feedSeed(): string {
  try {
    let s = sessionStorage.getItem(SEED_KEY);
    if (!s) {
      s = Math.random().toString(36).slice(2, 10);
      sessionStorage.setItem(SEED_KEY, s);
    }
    return s;
  } catch {
    return "";
  }
}

/** The delivery pincode the shopper last checked on a product page, if any. */
export function savedPincode(): string | null {
  try {
    const v = localStorage.getItem("tweekart_pincode");
    return v && /^[1-9][0-9]{5}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}
