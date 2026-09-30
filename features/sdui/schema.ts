/**
 * Server-driven UI (SDUI) contract for the Flutter customer app.
 *
 * Every app screen is a JSON document built here and rendered by a generic
 * engine in the app (tweekart-flutter/lib/sdui). The app ships only the
 * vocabulary below — node types and actions — never screen layouts, so a
 * layout change is a deploy of this repo, not an app release.
 *
 * A screen is addressed by its WEBSITE PATH ("/", "/category/phones",
 * "/products/iphone-13?…"). CMS links are already website paths, so every
 * banner and tile the admin configures works in the app unchanged, and a path
 * the app has no screen for degrades to "open on the website".
 *
 * COMPATIBILITY RULES (the app in users' hands may be months old):
 * - Never change the meaning of an existing field or node type; add new ones.
 * - Bump SDUI_SCHEMA only for a breaking change. The app sends the highest
 *   schema it understands (`x-sdui-schema`); build for that.
 * - The app skips node types it does not know, so a new type is safe to send
 *   as long as the screen still makes sense without it.
 */

export const SDUI_SCHEMA = 1;

// ─── Actions ────────────────────────────────────────────────────────────────

export type SduiAction =
  /** Push the SDUI screen for this website path. */
  | { type: "navigate"; route: string }
  /** Replace the current screen (e.g. changing sort on a listing). */
  | { type: "replace"; route: string }
  /** Open outside the app (a page the app has no screen for). */
  | { type: "open_url"; url: string }
  /** Native share sheet. */
  | { type: "share"; text: string; url?: string }
  /** Add to the signed-in (or guest) cart; the app handles auth and feedback. */
  | { type: "add_to_cart"; product_id: string; variant_id?: string; qty?: number }
  /** Add to cart, then go straight to checkout. */
  | { type: "buy_now"; product_id: string; variant_id?: string; qty?: number }
  | { type: "toggle_wishlist"; product_id: string }
  | { type: "back" };

// ─── Nodes ──────────────────────────────────────────────────────────────────

export type ImageRef = { url: string; aspect: number /* width / height */; alt?: string };

export type ProductCard = {
  id: string;
  name: string;
  brand: string;
  image: string | null;
  price: number;
  mrp: number;
  discount_pct: number | null;
  rating_avg: number;
  rating_count: number;
  /** Short uppercase chip, e.g. "REFURBISHED". */
  badge?: string;
  /** Set when 3 or fewer are left: the card shows "Only N left". */
  low_stock?: number;
  /** e.g. "COD available · Delivery in 3 days" (the website card's last line). */
  delivery_note?: string;
  action: SduiAction;
};

export type TextStyle = "display" | "title" | "subtitle" | "body" | "caption" | "label";
export type Tone = "default" | "muted" | "success" | "danger" | "accent";

/**
 * Fields every node may carry. `margin_top` is the gap above the node in
 * logical pixels, so section spacing follows the website's mobile layout
 * (hero 24, category tiles 32, …) from the server rather than the app.
 */
export type SduiNodeBase = { margin_top?: number };

export type SduiNode = SduiNodeBase & SduiNodeBody;

type SduiNodeBody =
  | { type: "carousel"; slides: Array<ImageRef & { action?: SduiAction }>; auto_play_ms?: number; show_arrows?: boolean }
  | { type: "banner_row"; banners: Array<ImageRef & { action?: SduiAction }> }
  | { type: "category_strip"; items: Array<{ label: string; image?: string; action: SduiAction }> }
  /** `size`: title font size (website: 24 over a rail, 20 over the all-products feed). */
  | { type: "section_header"; title: string; eyebrow?: string; action_label?: string; action?: SduiAction; size?: number }
  | { type: "product_rail"; items: ProductCard[] }
  /**
   * `next`: API path returning `{ items: ProductCard[], next: string | null }`
   * for infinite scroll; absent when everything is already here.
   */
  | {
      type: "product_grid";
      items: ProductCard[];
      next?: string | null;
      total?: number;
      /** "home": the homepage feed — the app may reorder it per shopper via POST feed/home (092). */
      feed?: "home";
    }
  | { type: "text"; text: string; style?: TextStyle; tone?: Tone; max_lines?: number }
  | { type: "image_gallery"; images: ImageRef[] }
  | { type: "price_block"; price: number; mrp: number; discount_pct: number | null; note?: string }
  | { type: "rating"; avg: number; count: number; action?: SduiAction }
  | { type: "chips"; label?: string; items: Array<{ label: string; selected?: boolean; disabled?: boolean; action?: SduiAction }> }
  | { type: "variant_strip"; label?: string; items: Array<{ label: string; image: string | null; price: number; selected: boolean; in_stock: boolean; action?: SduiAction }> }
  | { type: "key_value"; title?: string; rows: Array<{ key: string; value: string }> }
  | { type: "info_list"; items: Array<{ icon: SduiIcon; text: string; tone?: Tone }> }
  | { type: "expandable_text"; title: string; text: string; collapsed_lines?: number }
  | { type: "countdown"; ends_at: string; label: string; done_label: string }
  | { type: "search_bar"; placeholder: string; action: SduiAction }
  /** A live text field; `submit_route` has `{q}` replaced by the typed text. */
  | { type: "search_input"; placeholder: string; submit_route: string; initial?: string; autofocus?: boolean }
  | { type: "empty_state"; icon?: SduiIcon; title: string; body?: string; action_label?: string; action?: SduiAction }
  | { type: "card"; children: SduiNode[] }
  | { type: "divider" }
  | { type: "spacer"; size: number };

/** Icon names the app maps to its icon set; unknown names render nothing. */
export type SduiIcon =
  | "truck" | "cash" | "shield" | "clock" | "return" | "tag" | "star" | "search" | "cart" | "info" | "check" | "store";

export type SduiButton = { label: string; style: "primary" | "secondary"; action: SduiAction; disabled?: boolean };

export type SduiScreen = {
  schema: typeof SDUI_SCHEMA;
  /** The canonical route of this screen (after redirects/normalisation). */
  route: string;
  title?: string;
  app_bar: {
    kind: "home" | "title" | "none";
    title?: string;
    share?: { text: string; url: string };
    /**
     * The home header's search box (website TopNav/SearchBox on mobile):
     * `hint_prefix` stays put while `hint_words` are typed out one by one.
     */
    search?: { placeholder: string; hint_prefix?: string; hint_words?: string[]; action: SduiAction };
  };
  body: SduiNode[];
  /** Sticky footer, e.g. the product page's Add to cart / Buy now. */
  bottom_bar?: { buttons: SduiButton[] };
  /** Pull-to-refresh and cache hint for the app, in seconds. */
  max_age_s?: number;
};
