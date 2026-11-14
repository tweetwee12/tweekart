import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { upsertSellerBankAccount } from "@/features/seller/server";

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCT_RE = /^\d{6,18}$/;

// POST /api/seller/bank-account  { beneficiary_name, account_number, ifsc, bank_name, branch? }
export async function POST(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });
  // A suspended account cannot redirect its payouts (the change applies at once).
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const beneficiary_name = String(body?.beneficiary_name ?? "").trim();
  const account_number = String(body?.account_number ?? "").trim();
  const ifsc = String(body?.ifsc ?? "").trim().toUpperCase();
  const bank_name = String(body?.bank_name ?? "").trim();
  const branch = body?.branch ? String(body.branch).trim() : null;

  if (!beneficiary_name) return NextResponse.json({ ok: false, reason: "beneficiary_required" }, { status: 400 });
  if (!ACCT_RE.test(account_number)) return NextResponse.json({ ok: false, reason: "invalid_account_number" }, { status: 400 });
  if (!IFSC_RE.test(ifsc)) return NextResponse.json({ ok: false, reason: "invalid_ifsc" }, { status: 400 });
  if (!bank_name) return NextResponse.json({ ok: false, reason: "bank_name_required" }, { status: 400 });

  const res = await upsertSellerBankAccount(auth.userId, { beneficiary_name, account_number, ifsc, bank_name, branch });
  if (!res.ok) return NextResponse.json(res, { status: 500 });
  return NextResponse.json({ ok: true });
}
