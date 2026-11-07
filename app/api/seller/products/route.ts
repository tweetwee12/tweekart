import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { createSellerProduct, listSellerProducts } from "@/features/seller/server";
import { validateProductDraft } from "@/features/seller/types";
import { hsnMasterError } from "@/features/hsn/master";
import { pickupBlockFor } from "@/features/shipping/pickup";

export async function GET() {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ items: [] }, { status: 403 });
  return NextResponse.json({ items: await listSellerProducts(auth.userId) });
}

export async function POST(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const result = validateProductDraft(body);
  if (!result.ok) return NextResponse.json({ ok: false, errors: result.errors }, { status: 400 });
  // Only a code from the CBIC master: it prints on tax invoices.
  const hsnError = await hsnMasterError(result.value.hsn_code);
  if (hsnError) return NextResponse.json({ ok: false, errors: { hsn_code: hsnError } }, { status: 400 });
  // A listing nobody can collect is not a listing. Checked after the cheap
  // field validation so a seller with form errors hears about those first.
  const blocked = await pickupBlockFor(auth.userId);
  if (blocked) return NextResponse.json({ ok: false, ...blocked }, { status: 409 });
  try {
    const created = await createSellerProduct(auth.userId, result.value);
    return NextResponse.json({ ok: true, ...created });
  } catch (e) {
    // Variant-group refusals (migration 051) are the seller's problem to fix,
    // not a server fault: the family is full, or the listing they started
    // from isn't theirs. Anything else is a genuine error — rethrow it so it
    // still surfaces as a 500 rather than being silently swallowed here.
    const reason = e instanceof Error ? e.message : "";
    if (reason === "variant_group_full" || reason === "variation_source_not_found") {
      return NextResponse.json({ ok: false, reason }, { status: 409 });
    }
    throw e;
  }
}
