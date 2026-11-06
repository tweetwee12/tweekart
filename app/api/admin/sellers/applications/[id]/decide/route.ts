import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { redeemSellerReferralCode } from "@/features/agent/server";
import { generateNextSellerCode } from "@/features/admin/server/sellers";
import { isValidPincode } from "@/lib/pincode";
import { checkPickupServiceability } from "@/lib/serviceability";
import { resolveAddressState } from "@/lib/address-state";

// POST /api/admin/sellers/applications/[id]/decide  { decision: "approve" | "reject", reason? }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const decision = body?.decision;
  const reason = String(body?.reason ?? "").trim();

  if (decision !== "approve" && decision !== "reject") {
    return NextResponse.json({ ok: false, reason: "bad_decision" }, { status: 400 });
  }
  if (decision === "reject" && !reason) {
    return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: app } = await sb.from("seller_applications").select("*").eq("id", id).maybeSingle();
  if (!app) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  if (decision === "approve") {
    // Approving a seller Ekart will not collect from creates an account that
    // cannot ship: every listing they add would book against a pickup address
    // no rider visits. Refuse, and let the admin fix the address first
    // (/admin/shipping/pickup) or send the application back. Only a definite
    // refusal blocks — an unreachable Ekart must not stall approvals.
    const appPincode = String((app.pickup_address as { pincode?: unknown } | null)?.pincode ?? "").trim();
    if (isValidPincode(appPincode)) {
      const pickup = await checkPickupServiceability(appPincode);
      if (!pickup.collectible && pickup.reason === "no_pickup") {
        return NextResponse.json(
          { ok: false, reason: "pickup_not_serviceable", pincode: appPincode },
          { status: 409 }
        );
      }
    }

    await sb
      .from("seller_applications")
      .update({ status: "approved", reviewed_by: auth.userId, reviewed_at: new Date().toISOString() })
      .eq("id", id);
    // Flip user profile role + create sellers row.
    await sb
      .from("user_profiles")
      .upsert({ user_id: app.user_id, role: "seller", status: "active" }, { onConflict: "user_id" });
    // Keep an existing seller_code on re-approval (e.g. after a suspension)
    // rather than minting a second one for the same seller.
    const { data: existingSeller } = await sb
      .from("sellers")
      .select("seller_code, pickup_pincode, gst_number, gst_enrolment_id")
      .eq("user_id", app.user_id)
      .maybeSingle();
    const seller_code = existingSeller?.seller_code ?? (await generateNextSellerCode());
    const pickupCols = existingSeller?.pickup_pincode ? {} : await pickupFrom(app.pickup_address);
    // Courier quotes are made from sellers.pickup_* (migration 064), whose
    // backfill only reached sellers approved before it ran. Every later approval
    // has to fill it here or the seller ships from nowhere. Only when empty:
    // `sellers` is the live record, and a re-approval must not revert a pickup
    // location that was corrected after the application was filed.
    const { error: sellerErr } = await sb
      .from("sellers")
      .upsert(
        {
          user_id: app.user_id,
          business_name: app.business_name,
          seller_code,
          ...pickupCols,
          // Carry the verified GSTIN onto the live seller record (migration
          // 070). Same "only when empty" rule as the pickup location above:
          // `sellers` is the live document, so a re-approval after suspension
          // must not revert a GSTIN that has moved on since this application
          // was filed. It is not merely cosmetic — invoices and the GSTIN lock
          // read sellers.gst_number first.
          ...(existingSeller?.gst_number
            ? {}
            : { gst_number: app.gst_number, gst_verified_at: app.gst_verified_at }),
          // The GST enrolment number of a seller with no GSTIN (migration 102),
          // reported in GSTR-8 Table 3.1. Same "only when empty" rule.
          ...(existingSeller?.gst_enrolment_id || !app.gst_enrolment_id
            ? {}
            : { gst_enrolment_id: app.gst_enrolment_id })
        },
        { onConflict: "user_id" }
      );
    if (sellerErr) {
      // The application is already marked approved and the role flipped, so a
      // silent failure here leaves a "seller" with no sellers row at all.
      console.error("seller_row_upsert_failed", { application_id: id, user_id: app.user_id, error: sellerErr.message });
      return NextResponse.json({ ok: false, reason: "seller_row_failed" }, { status: 500 });
    }
    // Attribute the new seller to the agent whose code was used at apply time.
    // Failures (bad code, self-referral, already-attributed) are swallowed —
    // they shouldn't block the seller approval; the admin will see the audit.
    if (app.referral_code) {
      const redeem = await redeemSellerReferralCode(app.user_id, app.referral_code);
      if (!redeem.ok) {
        // Don't block approval — surface in server logs for follow-up.
        console.error("seller_referral_redeem_failed", {
          application_id: id,
          user_id: app.user_id,
          referral_code: app.referral_code,
          reason: redeem.reason
        });
      }
    }
  } else {
    await sb
      .from("seller_applications")
      .update({
        status: "rejected",
        rejection_reason: reason,
        reviewed_by: auth.userId,
        reviewed_at: new Date().toISOString()
      })
      .eq("id", id);
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "seller_application",
    entity_id: id,
    action: decision === "approve" ? "approve" : "reject",
    payload: { user_id: app.user_id, reason: decision === "reject" ? reason : undefined }
  });
  return NextResponse.json({ ok: true });
}

/**
 * The application's pickup address as sellers.pickup_* columns — the same
 * mapping migration 064's backfill used. An invalid pincode is left out rather
 * than written: the column's check constraint would fail the whole upsert, and
 * a missing origin shows up as "no pickup address" where an admin can fix it.
 *
 * The state is the pincode's (lib/address-state.ts): applications filed before
 * that rule carry typed states, and a no-GSTIN seller's selling state is read
 * from this column. If neither the pincode nor the typed text gives a real
 * state, the typed text is kept — approval is not the place to stop.
 */
async function pickupFrom(address: unknown): Promise<Record<string, string | null>> {
  const a = (address ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const pincode = text(a.pincode);
  if (!pincode || !isValidPincode(pincode)) return {};
  const state = await resolveAddressState(pincode, text(a.state));
  return {
    pickup_pincode: pincode,
    pickup_city: text(a.city),
    pickup_state: state.ok ? state.state : text(a.state),
    pickup_line1: text(a.line1)
  };
}
