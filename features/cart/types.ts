export type CartIssue =
  | { kind: "deleted" }
  | { kind: "unpublished" }
  | { kind: "out_of_stock" }
  | { kind: "qty_capped"; available: number }
  | { kind: "price_changed"; oldPrice: number; newPrice: number };

export type CartLine = {
  product_id: string;
  variant_id: string | null;
  qty: number;
  // Snapshot of product state at read time. Never trust the client for these.
  product?: {
    slug: string;
    name: string;
    brand: string;
    condition: "new" | "refurbished";
    image: string | null;
    price: number;
    mrp: number;
    stock: number;
    // Present only for variant lines — e.g. { Color: "Red", Size: "M" }.
    variant_attributes?: Record<string, string>;
  };
  line_total: number;
  issues: CartIssue[];
  blocks_checkout: boolean;
};

export type Coupon = {
  code: string;
  discount: number;       // absolute ₹ off subtotal
  label: string;          // e.g. "TWEEK40 · 40% off refurbished"
  waives_delivery: boolean;
};

export type CartSummary = {
  subtotal: number;       // sum of line_total for non-blocking lines
  savings: number;        // sum of (mrp - price) * qty
  discount: number;       // coupon discount
  /**
   * Always 0 in the cart: delivery is priced per seller's parcel at the
   * courier's rate once there is an address (migration 067), so it is added
   * at checkout. `total` excludes it.
   */
  delivery: number;
  delivery_at_checkout: true;
  total: number;
};

export type Cart = {
  lines: CartLine[];
  coupon: Coupon | null;
  summary: CartSummary;
  can_checkout: boolean;  // false if any line blocks checkout or cart empty
};

// Guest cart in localStorage stores only the minimum — never trust client prices.
export type GuestLine = { product_id: string; variant_id: string | null; qty: number };

export const GUEST_CART_KEY = "tweekart_cart";
