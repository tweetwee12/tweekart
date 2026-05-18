import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { FREE_DELIVERY_THRESHOLD, DELIVERY_FEE } from "@/lib/pricing";
import type { Cart, CartIssue, CartLine, Coupon, GuestLine } from "./types";

type RawLine = { product_id: string; qty: number; price_at_add?: number | null };

const PRODUCT_SELECT = `
  id, slug, name, condition, price, mrp, stock,
  images, approval_status, visible,
  brand:brands(name)
`;

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  condition: "new" | "refurbished";
  price: number;
  mrp: number;
  stock: number;
  images: string[];
  approval_status: "approved" | "pending" | "rejected";
  visible: boolean;
  brand: { name: string } | null;
};

type BuildCartOptions = {
  coupon?: Coupon | null;
  // Async resolver invoked once the subtotal is known. Lets callers consult a
  // stored coupon code against the DB without a two-pass buildCart.
  resolveCoupon?: (subtotal: number) => Promise<Coupon | null>;
};

// Hydrate raw {product_id, qty} lines against the current products table.
// Returns a fully validated cart with per-line issues and a summary.
// Same function powers both DB-backed and guest carts.
export async function buildCart(rawLines: RawLine[], options: BuildCartOptions = {}): Promise<Cart> {
  if (rawLines.length === 0) {
    return {
      lines: [],
      coupon: null,
      summary: { subtotal: 0, savings: 0, discount: 0, delivery: 0, total: 0 },
      can_checkout: false
    };
  }

  const ids = Array.from(new Set(rawLines.map(l => l.product_id)));
  const sb = await supabaseServer();
  const { data, error } = await sb.from("products").select(PRODUCT_SELECT).in("id", ids);
  if (error) throw error;
  const byId = new Map<string, ProductRow>(
    ((data ?? []) as unknown as ProductRow[]).map(p => [p.id, p])
  );

  const lines: CartLine[] = rawLines.map(raw => {
    const product = byId.get(raw.product_id);
    const issues: CartIssue[] = [];
    let qty = raw.qty;

    if (!product) {
      return { product_id: raw.product_id, qty, line_total: 0, issues: [{ kind: "deleted" }], blocks_checkout: true };
    }
    if (product.approval_status !== "approved" || !product.visible) {
      issues.push({ kind: "unpublished" });
    }
    if (product.stock <= 0) {
      issues.push({ kind: "out_of_stock" });
    } else if (qty > product.stock) {
      issues.push({ kind: "qty_capped", available: product.stock });
      qty = product.stock;
    }
    if (raw.price_at_add != null && raw.price_at_add !== product.price) {
      issues.push({ kind: "price_changed", oldPrice: raw.price_at_add, newPrice: product.price });
    }

    const blocks_checkout =
      issues.some(i => i.kind === "deleted" || i.kind === "unpublished" || i.kind === "out_of_stock");

    return {
      product_id: raw.product_id,
      qty,
      product: {
        slug: product.slug,
        name: product.name,
        brand: product.brand?.name ?? "",
        condition: product.condition,
        image: product.images[0] ?? null,
        price: product.price,
        mrp: product.mrp,
        stock: product.stock
      },
      line_total: blocks_checkout ? 0 : product.price * qty,
      issues,
      blocks_checkout
    };
  });

  const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
  const savings = lines.reduce((s, l) => {
    if (l.blocks_checkout || !l.product) return s;
    return s + Math.max(0, l.product.mrp - l.product.price) * l.qty;
  }, 0);

  const coupon = options.resolveCoupon ? await options.resolveCoupon(subtotal) : options.coupon ?? null;
  const discount = coupon ? Math.min(coupon.discount, subtotal) : 0;
  const afterDiscount = Math.max(0, subtotal - discount);
  const waivesDelivery = coupon?.waives_delivery ?? false;
  const delivery = waivesDelivery || afterDiscount === 0 || afterDiscount >= FREE_DELIVERY_THRESHOLD
    ? 0
    : DELIVERY_FEE;
  const total = afterDiscount + delivery;

  const can_checkout =
    lines.length > 0 && lines.every(l => !l.blocks_checkout);

  return {
    lines,
    coupon,
    summary: { subtotal, savings, discount, delivery, total },
    can_checkout
  };
}

export function normalizeGuestLines(lines: GuestLine[]): GuestLine[] {
  const map = new Map<string, number>();
  for (const l of lines) {
    if (!l.product_id || l.qty <= 0) continue;
    map.set(l.product_id, (map.get(l.product_id) ?? 0) + Math.floor(l.qty));
  }
  return Array.from(map, ([product_id, qty]) => ({ product_id, qty }));
}
