import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { denyResponse } from "@/lib/api-guard";
import { writeAuditLog } from "@/features/admin/audit";
import { PICKUP_PUSH_BATCH, pushPickupsToEkart } from "@/features/shipping/pickup-admin";

// Each seller is a round trip to Ekart, so give the bulk pass the whole window
// the plan allows; PICKUP_PUSH_BATCH keeps the work comfortably inside it.
export const maxDuration = 60;

/**
 * POST /api/admin/shipping/pickup  { seller_id?: string }
 *
 * Registers pickup addresses with Ekart: one seller when `seller_id` is given,
 * otherwise a batch of those whose address is complete and not yet registered.
 * A bulk call returns `remaining`, and the client calls back until it is zero —
 * sellers registered by an earlier batch are skipped, so resuming is safe.
 *
 * These are real writes against a live courier account, so each registration is
 * audit-logged with the alias Ekart returned — that alias is what later
 * shipments name as their pickup and return location, and if a parcel is ever
 * collected from the wrong doorstep this is the trail back to who filed it.
 */
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const body = await req.json().catch(() => ({}));
  const sellerId = typeof body?.seller_id === "string" && body.seller_id ? body.seller_id : null;

  const summary = await pushPickupsToEkart(
    sellerId ? { sellerIds: [sellerId] } : { limit: PICKUP_PUSH_BATCH }
  );
  if (summary.not_configured) {
    return NextResponse.json(
      { ...summary, message: "Ekart is not configured on this environment." },
      { status: 503 }
    );
  }

  for (const r of summary.results) {
    // Only a fresh registration is worth a log line. An address Ekart already
    // held is a no-op the audit trail should not pretend was an action.
    if (r.ok && r.alias && !r.already) {
      await writeAuditLog({
        actor_user_id: auth.userId,
        entity_type: "seller",
        entity_id: r.seller_id,
        action: "pickup_ekart_register",
        payload: { alias: r.alias, seller_code: r.seller_code }
      });
    }
  }

  return NextResponse.json(summary);
}
