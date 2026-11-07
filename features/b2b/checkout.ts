import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAddress } from "@/features/addresses/server";
import type { B2BOrder } from "./types";

// Atomic B2B order creation. The trust-boundary work (row locks on every
// product, stock re-check, MOQ check, tier resolution, stock decrement and
// cart clear) happens inside the `place_b2b_order` Postgres RPC —
// see lib/supabase/migrations/004_b2b_checkout_hardening.sql.
//
// No payment-expiry timer like B2C: B2B uses async bank transfer with admin
// receipt verification, so cancellations are admin-driven. Stock is restored
// via restore_b2b_order_stock() when an order is rejected or cancelled.
export async function createB2BOrder(
  userId: string,
  addressId: string
): Promise<{ ok: true; order: B2BOrder } | { ok: false; reason: string }> {
  const address = await getAddress(userId, addressId);
  if (!address) return { ok: false, reason: "address_not_found" };

  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("place_b2b_order", {
    p_user_id: userId,
    p_address_id: addressId,
    p_address_snapshot: {
      name: address.name,
      phone: address.phone,
      line1: address.line1,
      line2: address.line2,
      city: address.city,
      state: address.state,
      pincode: address.pincode
    }
  });

  if (error) {
    return { ok: false, reason: normalizeRpcError(error.message) };
  }

  const result = data as { order_id: string };
  const order = await getB2BOrder(userId, result.order_id);
  if (!order) return { ok: false, reason: "order_not_found_after_create" };
  return { ok: true, order };
}

function normalizeRpcError(msg: string): string {
  const cleaned = msg.replace(/^.*ERROR:\s*/i, "").trim();
  const colon = cleaned.indexOf(":");
  return colon >= 0 ? cleaned.slice(0, colon) : cleaned;
}

export async function getB2BOrder(userId: string, orderId: string): Promise<B2BOrder | null> {
  const sb = await supabaseServer();
  const { data: row } = await sb.from("b2b_orders").select("*").eq("user_id", userId).eq("id", orderId).maybeSingle();
  if (!row) return null;
  // HSN is read live from products (not snapshotted into b2b_order_items):
  // it is a stable product classification, so the live value is correct for
  // the tax invoice and also covers orders placed before HSN existed.
  const { data: items } = await sb
    .from("b2b_order_items")
    .select("*, product:products(hsn_code)")
    .eq("order_id", orderId);
  type Item = {
    product_id: string;
    name: string;
    brand: string | null;
    condition: "new" | "refurbished";
    image: string | null;
    qty: number;
    tier_label: string;
    unit_price: number;
    line_total: number;
    product: { hsn_code: string | null } | null;
  };
  return {
    id: row.id,
    order_no: row.order_no,
    status: row.status,
    totals: { subtotal: row.subtotal, delivery_fee: row.delivery_fee, tax: row.tax, total: row.total },
    items: ((items ?? []) as Item[]).map(({ product, ...it }) => ({ ...it, hsn_code: product?.hsn_code ?? null })),
    address_snapshot: row.address_snapshot,
    // select("*"): absent (undefined) on a database without migration 107.
    buyer_gstin: (row.buyer_gstin as string | null | undefined) || null
  };
}

export async function listActiveBankAccounts() {
  const sb = await supabaseServer();
  const { data, error } = await sb.from("bank_accounts").select("*").eq("active", true).order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}
