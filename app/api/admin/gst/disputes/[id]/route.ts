import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { denyResponse } from "@/lib/api-guard";
import { answerDispute } from "@/features/seller/gstDisputes";

// POST /api/admin/gst/disputes/:id  { status: "resolved" | "rejected" | "open", reply }
// Answers a seller's GST dispute. Closing one needs a reply (the seller reads
// it on /seller/gst); the before and after rows go into the audit log.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as { status?: unknown; reply?: unknown };
  const status = body.status;
  if (status !== "resolved" && status !== "rejected" && status !== "open") {
    return NextResponse.json({ ok: false, reason: "bad_status" }, { status: 400 });
  }
  const res = await answerDispute(auth.userId, id, status, typeof body.reply === "string" ? body.reply : "");
  if (!res.ok) {
    const code = res.reason === "not_found" ? 404 : res.reason === "not_set_up" ? 503 : 400;
    return NextResponse.json(res, { status: code });
  }
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "gst_dispute",
    entity_id: id,
    action: "gst_dispute_answer",
    payload: { before: res.before, after: res.after }
  });
  return NextResponse.json({ ok: true });
}
