import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { checkAlternatePhone } from "@/lib/phone";

/**
 * The seller's second mobile number (migration 090). Booking refuses "Ready to
 * ship" without one, and it is the fallback consignee alternate Ekart gets on
 * orders placed before customers had to give one.
 *
 * Unlike contact phone, GSTIN and PAN it is not identity data — nobody is
 * invoiced or paid by it — so the seller sets it directly, with no review.
 * Live value on `sellers`; an application's value is the fallback until then.
 */
export async function getSellerAlternatePhone(
  userId: string
): Promise<{ alternate_phone: string | null; contact_phone: string | null }> {
  const sb = supabaseAdmin();
  const [{ data: seller }, { data: app }] = await Promise.all([
    sb.from("sellers").select("contact_phone, alternate_phone").eq("user_id", userId).maybeSingle(),
    sb
      .from("seller_applications")
      .select("contact_phone, alternate_phone")
      .eq("user_id", userId)
      .eq("status", "approved")
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ]);
  const s = seller as { contact_phone: string | null; alternate_phone: string | null } | null;
  const a = app as { contact_phone: string | null; alternate_phone: string | null } | null;
  return {
    alternate_phone: s?.alternate_phone ?? a?.alternate_phone ?? null,
    contact_phone: s?.contact_phone ?? a?.contact_phone ?? null
  };
}

export async function setSellerAlternatePhone(
  userId: string,
  raw: unknown
): Promise<{ ok: true; alternate_phone: string } | { ok: false; reason: "not_a_seller" | "invalid"; error?: string }> {
  const { contact_phone } = await getSellerAlternatePhone(userId);
  const alt = checkAlternatePhone(typeof raw === "string" ? raw : null, contact_phone);
  if (!alt.ok) return { ok: false, reason: "invalid", error: alt.error };
  const { data, error } = await supabaseAdmin()
    .from("sellers")
    .update({ alternate_phone: alt.value })
    .eq("user_id", userId)
    .select("user_id");
  if (error) throw error;
  if (!data || data.length === 0) return { ok: false, reason: "not_a_seller" };
  return { ok: true, alternate_phone: alt.value };
}
