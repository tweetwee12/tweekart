import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Whether a new seller must prove their GSTIN with GSTN's OTP before applying
 * (migration 087, the switch on /admin/sellers).
 *
 * Fails closed: if the row cannot be read, verification stays required, so a
 * database hiccup never quietly opens signup to unproved GSTINs.
 */
export async function isGstVerificationRequired(): Promise<boolean> {
  const { data, error } = await supabaseAdmin()
    .from("seller_signup_settings")
    .select("require_gst_verification")
    .eq("id", 1)
    .maybeSingle();
  if (error || !data) return true;
  return (data as { require_gst_verification: boolean }).require_gst_verification !== false;
}

export async function setGstVerificationRequired(required: boolean, adminId: string): Promise<{ ok: boolean }> {
  const { error } = await supabaseAdmin()
    .from("seller_signup_settings")
    .upsert(
      { id: 1, require_gst_verification: required, updated_at: new Date().toISOString(), updated_by: adminId },
      { onConflict: "id" }
    );
  return { ok: !error };
}
