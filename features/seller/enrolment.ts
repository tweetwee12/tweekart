import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isValidEnrolmentId, normalizeEnrolmentId } from "@/lib/gst/enrolment";
import { getSellerGstStatus } from "./gst";

/**
 * A seller with no GSTIN records their GST portal enrolment number
 * (Notification 37/2023-CT, migration 102). Saved directly, like the alternate
 * phone: it is reported in GSTR-8 Table 3.1 as given, and the admin sees it on
 * the master sheet; there is nothing for a review queue to check it against.
 *
 * Refused for a seller who has a GSTIN — enrolment stops being valid from the
 * day a person registers, and their GSTIN is what GSTR-8 needs.
 */
export async function saveSellerEnrolmentId(
  userId: string,
  raw: string
): Promise<{ ok: true; enrolment_id: string } | { ok: false; reason: "invalid_enrolment_id" | "has_gstin" | "write_failed" }> {
  const value = normalizeEnrolmentId(raw);
  if (!isValidEnrolmentId(value)) return { ok: false, reason: "invalid_enrolment_id" };

  const status = await getSellerGstStatus(userId);
  if (status.recorded) return { ok: false, reason: "has_gstin" };

  const { error } = await supabaseAdmin().from("sellers").update({ gst_enrolment_id: value }).eq("user_id", userId);
  if (error) {
    console.error("[enrolment] could not save:", error.message);
    return { ok: false, reason: "write_failed" };
  }
  return { ok: true, enrolment_id: value };
}
