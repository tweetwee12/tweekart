import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// ----------- Reviews moderation -----------------------------------------

export type AdminReviewRow = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  status: "pending" | "approved" | "rejected";
  verified_purchase: boolean;
  created_at: string;
  product: { id: string; slug: string; name: string } | null;
  user_email: string | null;
  user_id: string;
};

export async function listAdminReviews(
  status: "pending" | "approved" | "rejected" | "all" = "pending"
): Promise<AdminReviewRow[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("reviews")
    .select(`
      id, rating, title, body, status, verified_purchase, created_at, user_id,
      product:products(id, slug, name)
    `)
    .order("created_at", { ascending: false })
    .limit(200);
  if (status !== "all") q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;

  const rows = (data ?? []) as Array<{
    id: string; rating: number; title: string | null; body: string | null;
    status: "pending" | "approved" | "rejected"; verified_purchase: boolean;
    created_at: string; user_id: string;
    product: { id: string; slug: string; name: string } | { id: string; slug: string; name: string }[] | null;
  }>;

  const admin = supabaseAdmin();
  const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emailById = new Map<string, string | null>(
    (authPage?.users ?? []).map(u => [u.id, u.email ?? null])
  );

  return rows.map(r => {
    const product = Array.isArray(r.product) ? r.product[0] ?? null : r.product;
    return {
      id: r.id,
      rating: r.rating,
      title: r.title,
      body: r.body,
      status: r.status,
      verified_purchase: r.verified_purchase,
      created_at: r.created_at,
      product,
      user_id: r.user_id,
      user_email: emailById.get(r.user_id) ?? null
    };
  });
}
