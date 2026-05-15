"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Landmark, Pencil, Loader2, Save, X } from "lucide-react";
import type { SellerBankAccount } from "@/features/seller/server";

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCT_RE = /^\d{6,18}$/;

export function BankAccountCard({ initial }: { initial: SellerBankAccount | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(initial === null);
  const [saving, setSaving] = useState(false);
  const [, startTransition] = useTransition();

  const [beneficiary, setBeneficiary] = useState(initial?.beneficiary_name ?? "");
  const [accountNumber, setAccountNumber] = useState(initial?.account_number ?? "");
  const [ifsc, setIfsc] = useState(initial?.ifsc ?? "");
  const [bankName, setBankName] = useState(initial?.bank_name ?? "");
  const [branch, setBranch] = useState(initial?.branch ?? "");

  const ifscValid = !ifsc || IFSC_RE.test(ifsc);
  const acctValid = !accountNumber || ACCT_RE.test(accountNumber);
  const canSubmit = beneficiary && ACCT_RE.test(accountNumber) && IFSC_RE.test(ifsc) && bankName && !saving;

  async function submit() {
    setSaving(true);
    try {
      const res = await fetch("/api/seller/bank-account", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          beneficiary_name: beneficiary,
          account_number: accountNumber,
          ifsc,
          bank_name: bankName,
          branch: branch || null
        })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) alert(`Failed: ${out.reason ?? res.statusText}`);
      else {
        setEditing(false);
        startTransition(() => router.refresh());
      }
    } finally { setSaving(false); }
  }

  function cancel() {
    setBeneficiary(initial?.beneficiary_name ?? "");
    setAccountNumber(initial?.account_number ?? "");
    setIfsc(initial?.ifsc ?? "");
    setBankName(initial?.bank_name ?? "");
    setBranch(initial?.branch ?? "");
    setEditing(false);
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5">
      <header className="flex items-center justify-between">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <Landmark size={18} strokeWidth={1.75} className="text-orange-600" />
          Payout bank account
        </h2>
        {!editing && initial && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-ink-200 text-ink-700 text-[12px] font-bold hover:bg-ink-100"
          >
            <Pencil size={14} strokeWidth={2} />
            Edit
          </button>
        )}
      </header>

      {!editing && initial ? (
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <dt className="text-ink-500">Beneficiary</dt>
          <dd className="font-semibold">{initial.beneficiary_name}</dd>
          <dt className="text-ink-500">Account number</dt>
          <dd className="font-mono">•••• {initial.account_number.slice(-4)}</dd>
          <dt className="text-ink-500">IFSC</dt>
          <dd className="font-mono">{initial.ifsc}</dd>
          <dt className="text-ink-500">Bank</dt>
          <dd>{initial.bank_name}{initial.branch ? ` · ${initial.branch}` : ""}</dd>
        </dl>
      ) : (
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field label="Beneficiary name">
            <input value={beneficiary} onChange={e => setBeneficiary(e.target.value)} className="input" placeholder="As per bank record" />
          </Field>
          <Field label="Bank name">
            <input value={bankName} onChange={e => setBankName(e.target.value)} className="input" placeholder="State Bank of India" />
          </Field>
          <Field label="Account number" error={!acctValid ? "6–18 digits, numbers only" : null}>
            <input value={accountNumber} onChange={e => setAccountNumber(e.target.value.replace(/\D/g, ""))} className="input" inputMode="numeric" />
          </Field>
          <Field label="IFSC" error={!ifscValid ? "Format: ABCD0123456" : null}>
            <input value={ifsc} onChange={e => setIfsc(e.target.value.toUpperCase())} className="input font-mono" />
          </Field>
          <Field label="Branch (optional)">
            <input value={branch} onChange={e => setBranch(e.target.value)} className="input" placeholder="MG Road, Bengaluru" />
          </Field>
          <div className="flex items-end justify-end gap-2">
            {initial && (
              <button type="button" onClick={cancel} className="inline-flex items-center gap-1.5 h-10 px-4 rounded border border-ink-200 text-ink-700 text-[13px] font-bold hover:bg-ink-100">
                <X size={14} strokeWidth={2} /> Cancel
              </button>
            )}
            <button
              type="button"
              disabled={!canSubmit}
              onClick={submit}
              className="inline-flex items-center gap-1.5 h-10 px-5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} strokeWidth={2} />}
              {initial ? "Save changes" : "Save bank account"}
            </button>
          </div>
        </div>
      )}

      <style>{`
        .input {
          width: 100%; height: 40px; padding: 0 12px;
          border: 1px solid #e5e7eb; border-radius: 6px;
          font-size: 13px; outline: none; background: white;
        }
        .input:focus { border-color: #FF7A0F; }
      `}</style>
    </section>
  );
}

function Field({ label, error, children }: { label: string; error?: string | null; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600 mb-1">{label}</div>
      {children}
      {error && <div className="text-[11px] text-danger-700 mt-1">{error}</div>}
    </label>
  );
}
