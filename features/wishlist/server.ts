import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

export async function listWishlistIds(userId: string): Promise<string[]> {
  const sb = await supabaseServer();
  const { data } = await sb.from("wishlist_items").select("product_id").eq("user_id", userId);
  return (data ?? []).map((r: { product_id: string }) => r.product_id);
}

export async function listWishlistProducts(userId: string) {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("wishlist_items")
    .select(`
      added_at,
      product:products!inner(
        id, slug, name, condition, price, mrp, stock, images,
        approval_status, visible,
        brand:brands(name)
      )
    `)
    .eq("user_id", userId)
    .order("added_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((row: { added_at: string; product: { id: string; slug: string; name: string; condition: "new" | "refurbished"; price: number; mrp: number; stock: number; images: string[]; approval_status: string; visible: boolean; brand: { name: string } | null } }) => ({
    added_at: row.added_at,
    ...row.product,
    brand: row.product.brand?.name ?? "",
    available: row.product.approval_status === "approved" && row.product.visible && row.product.stock > 0
  }));
}

export async function toggleWishlist(userId: string, productId: string): Promise<{ in_wishlist: boolean }> {
  const sb = await supabaseServer();
  const { data: existing } = await sb
    .from("wishlist_items")
    .select("user_id")
    .eq("user_id", userId)
    .eq("product_id", productId)
    .maybeSingle();
  if (existing) {
    await sb.from("wishlist_items").delete().eq("user_id", userId).eq("product_id", productId);
    return { in_wishlist: false };
  }
  await sb.from("wishlist_items").insert({ user_id: userId, product_id: productId });
  return { in_wishlist: true };
}
