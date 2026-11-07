import { NextResponse } from "next/server";
import { requireAgent } from "@/features/agent/auth";
import { updateReferredSellerProduct, agentOwnsSellerReferral } from "@/features/agent/server";
import { writeAuditLog } from "@/features/admin/audit";
import { validateProductDraft } from "@/features/seller/types";
import { hsnMasterError } from "@/features/hsn/master";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ sellerId: string; id: string }> }
) {
  const auth = await requireAgent();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const { sellerId, id } = await params;

  if (!(await agentOwnsSellerReferral(auth.agent.user_id, sellerId))) {
    return NextResponse.json({ ok: false, reason: "not_your_referral" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const result = validateProductDraft(body);
  if (!result.ok) return NextResponse.json({ ok: false, errors: result.errors }, { status: 400 });
  // Only a code from the CBIC master: it prints on tax invoices.
  const hsnError = await hsnMasterError(result.value.hsn_code);
  if (hsnError) return NextResponse.json({ ok: false, errors: { hsn_code: hsnError } }, { status: 400 });

  const flags = {
    cod_available: typeof body?.cod_available === "boolean" ? body.cod_available : undefined,
    visible: typeof body?.visible === "boolean" ? body.visible : undefined
  };

  const ok = await updateReferredSellerProduct(auth.agent.user_id, id, result.value, flags);
  if (!ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });

  await writeAuditLog({
    actor_user_id: auth.agent.user_id,
    entity_type: "product",
    entity_id: id,
    action: "product_update",
    payload: {
      source: "agent_referral_edit",
      seller_id: sellerId,
      name: result.value.name
    }
  });

  return NextResponse.json({ ok: true });
}
