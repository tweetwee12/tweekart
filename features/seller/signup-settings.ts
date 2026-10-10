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

/**
 * Whether new sellers may register (migration 100, the switch on
 * /admin/sellers). Off only blocks new applications — existing sellers still
 * log in.
 *
 * Fails open: an unreadable row (or 100 not applied yet) keeps registration as
 * it was, rather than shutting signup by accident.
 */
export async function isSellerRegistrationOpen(): Promise<boolean> {
  const { data, error } = await supabaseAdmin()
    .from("seller_signup_settings")
    .select("allow_seller_registration")
    .eq("id", 1)
    .maybeSingle();
  if (error || !data) return true;
  return (data as { allow_seller_registration: boolean }).allow_seller_registration !== false;
}

export type SellerSignupSettingsPatch = {
  require_gst_verification?: boolean;
  allow_seller_registration?: boolean;
};

export async function setSellerSignupSettings(
  patch: SellerSignupSettingsPatch,
  adminId: string
): Promise<{ ok: boolean }> {
  const { error } = await supabaseAdmin()
    .from("seller_signup_settings")
    .upsert(
      { id: 1, ...patch, updated_at: new Date().toISOString(), updated_by: adminId },
      { onConflict: "id" }
    );
  return { ok: !error };
}
