import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAddress } from "@/features/addresses/server";
import { readB2BCart, clearB2BCart } from "./cart";
import type { B2BOrder } from "./types";

function makeOrderNo(): string {
  const rand = () => Math.floor(1000 + Math.random() * 9000);
  return `TKB-${rand()}-${rand()}`;
}

export async function createB2BOrder(
  userId: string,
  addressId: string
): Promise<{ ok: true; order: B2BOrder } | { ok: false; reason: string }> {
  const cart = await readB2BCart(userId);
  if (!cart.can_checkout) return { ok: false, reason: "cart_invalid" };

  const address = await getAddress(userId, addressId);
  if (!address) return { ok: false, reason: "address_not_found" };

  const sb = await supabaseServer();
  const { data: row, error } = await sb
    .from("b2b_orders")
    .insert({
      order_no: makeOrderNo(),
      user_id: userId,
      address_id: addressId,
      address_snapshot: {
        name: address.name,
        phone: address.phone,
        line1: address.line1,
        line2: address.line2,
        city: address.city,
        state: address.state,
        pincode: address.pincode
      },
      status: "verification_pending",
      subtotal: cart.totals.subtotal,
      delivery_fee: cart.totals.delivery_fee,
      tax: cart.totals.tax,
      total: cart.totals.total,
      submitted_at: new Date().toISOString()
    })
    .select("*")
    .single();
  if (error || !row) return { ok: false, reason: error?.message ?? "insert_failed" };

  const items = cart.lines.map(l => ({
    order_id: row.id,
    product_id: l.product_id,
    name: l.product!.name,
    brand: l.product!.brand,
    condition: l.product!.condition,
    image: l.product!.image,
    qty: l.qty,
    tier_label: l.active_tier!.label,
    unit_price: l.unit_price,
    line_total: l.line_total
  }));
  const { error: itemsErr } = await sb.from("b2b_order_items").insert(items);
  if (itemsErr) return { ok: false, reason: itemsErr.message };

  await clearB2BCart(userId);

  return {
    ok: true,
    order: {
      id: row.id,
      order_no: row.order_no,
      status: row.status,
      totals: cart.totals,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- order_id intentionally stripped from each item
      items: items.map(({ order_id, ...rest }) => rest),
      address_snapshot: row.address_snapshot
    }
  };
}

export async function getB2BOrder(userId: string, orderId: string): Promise<B2BOrder | null> {
  const sb = await supabaseServer();
  const { data: row } = await sb.from("b2b_orders").select("*").eq("user_id", userId).eq("id", orderId).maybeSingle();
  if (!row) return null;
  const { data: items } = await sb.from("b2b_order_items").select("*").eq("order_id", orderId);
  return {
    id: row.id,
    order_no: row.order_no,
    status: row.status,
    totals: { subtotal: row.subtotal, delivery_fee: row.delivery_fee, tax: row.tax, total: row.total },
    items: (items ?? []).map((it: { product_id: string; name: string; brand: string | null; condition: "new" | "refurbished"; image: string | null; qty: number; tier_label: string; unit_price: number; line_total: number }) => it),
    address_snapshot: row.address_snapshot
  };
}

export async function listActiveBankAccounts() {
  const sb = await supabaseServer();
  const { data, error } = await sb.from("bank_accounts").select("*").eq("active", true).order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}
