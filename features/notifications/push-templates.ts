/**
 * Ready-made App push campaigns (Admin → App push): playful, urgent copy an
 * admin picks and then fills in. Anything offer-specific is a [PLACEHOLDER]
 * in square brackets — the form refuses to send while one is left, so a
 * template can never go out half-written. Keep each title ≤ 65 characters
 * and body ≤ 240 (validateCampaign's limits), and promise nothing the store
 * does not do: the offer itself always comes from the admin's placeholders.
 */
export type PushTemplate = {
  id: string;
  /** Shown on the template card. */
  label: string;
  tone: "Urgent" | "Playful" | "Festive" | "FOMO";
  title: string;
  body: string;
  /** Where a tap goes (a website path the app opens). */
  route: string;
};

export const PUSH_TEMPLATES: PushTemplate[] = [
  {
    id: "flash-sale",
    label: "Flash sale",
    tone: "Urgent",
    title: "⚡ Flash sale is LIVE — [DISCOUNT] off!",
    body: "Prices this low don't stick around. Up to [DISCOUNT] off on [CATEGORY] for the next [HOURS] hours only. Blink and it's gone!",
    route: "/"
  },
  {
    id: "coupon",
    label: "Coupon drop",
    tone: "Playful",
    title: "🎁 Psst… a secret coupon just for you",
    body: "Use code [CODE] for [DISCOUNT] off your next order. Don't tell your friends. Actually, do — we're not that secretive. Valid till [DATE].",
    route: "/"
  },
  {
    id: "last-chance",
    label: "Last chance",
    tone: "Urgent",
    title: "⏰ Last call! Sale ends at midnight",
    body: "Your cart called. It's lonely. [DISCOUNT] off ends tonight at 11:59 PM — after that, prices go back to being boring.",
    route: "/"
  },
  {
    id: "weekend",
    label: "Weekend deals",
    tone: "Playful",
    title: "🛋️ Weekend plans: shop from the sofa",
    body: "No traffic, no queues, just [DISCOUNT] off on [CATEGORY]. The only thing you'll need to lift is your thumb. This weekend only!",
    route: "/"
  },
  {
    id: "new-arrivals",
    label: "New arrivals",
    tone: "FOMO",
    title: "👀 Fresh stock just landed",
    body: "New [CATEGORY] is here and it's already getting snapped up. Be the first to grab it before your neighbour does.",
    route: "/products?sort=new"
  },
  {
    id: "low-stock",
    label: "Selling fast",
    tone: "FOMO",
    title: "🔥 [PRODUCT] is flying off the shelves",
    body: "Only a few left and people are clearly obsessed. If you've been thinking about it, this is your sign. Stock won't last!",
    route: "/"
  },
  {
    id: "payday",
    label: "Payday treat",
    tone: "Playful",
    title: "💸 Salary credited? Treat yourself",
    body: "You worked hard all month. Your wallet deserves a little joy too. [DISCOUNT] off with code [CODE] — today only.",
    route: "/"
  },
  {
    id: "midnight",
    label: "Midnight sale",
    tone: "Urgent",
    title: "🌙 Midnight madness starts NOW",
    body: "Night owls get the best deals. [DISCOUNT] off on everything until 6 AM. Sleep can wait, savings can't.",
    route: "/"
  },
  {
    id: "festive",
    label: "Festive sale",
    tone: "Festive",
    title: "🪔 [FESTIVAL] sale is here!",
    body: "Light up the celebrations with up to [DISCOUNT] off. Gifts, décor, outfits — sorted in one app. Offer ends [DATE], so don't be fashionably late!",
    route: "/"
  },
  {
    id: "clearance",
    label: "Clearance",
    tone: "Urgent",
    title: "🏷️ Everything must go — up to [DISCOUNT] off",
    body: "We're clearing shelves and the prices are embarrassing (for us, not you). Once it's gone, it's gone for good.",
    route: "/products?sort=discount"
  },
  {
    id: "comeback",
    label: "We miss you",
    tone: "Playful",
    title: "🥺 It's been a while…",
    body: "We noticed you haven't dropped by. We're not crying, you're crying. Come back and get [DISCOUNT] off with code [CODE].",
    route: "/"
  },
  {
    id: "cod",
    label: "Pay on delivery",
    tone: "Playful",
    title: "🤝 Trust issues? Pay when it arrives",
    body: "Cash on delivery on thousands of products. See it, love it, then pay for it. Shop [CATEGORY] now.",
    route: "/"
  }
];

/** The [PLACEHOLDERS] still left in a piece of text. */
export function placeholdersIn(text: string): string[] {
  return [...new Set(text.match(/\[[A-Z][A-Z _-]*\]/g) ?? [])];
}
