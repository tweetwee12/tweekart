"use client";
import { useEffect, useRef, useState } from "react";
import { Copy, Upload, FileText, ArrowLeft, ArrowRight, Building2 } from "lucide-react";
import { rupees } from "@/lib/format";
import { RECEIPT_ALLOWED_TYPES, RECEIPT_MAX_BYTES, type BankAccount } from "../types";

type Props = {
  orderId: string;
  orderNo: string;
  total: number;
  onBack: () => void;
  onSubmitted: () => void;
};

export function BankTransferStep({ orderId, orderNo, total, onBack, onSubmitted }: Props) {
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [selectedBank, setSelectedBank] = useState<string>("");
  const [file, setFile] = useState<File | null>(null);
  const [payerNote, setPayerNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/b2b/bank-accounts");
      const data = await res.json();
      setAccounts(data.items ?? []);
      if ((data.items ?? []).length > 0) setSelectedBank(data.items[0].id);
    })();
  }, []);

  function pickFile(f: File | null) {
    setError(null);
    if (!f) {
      setFile(null);
      return;
    }
    if (!RECEIPT_ALLOWED_TYPES.includes(f.type as (typeof RECEIPT_ALLOWED_TYPES)[number])) {
      setError("Upload a PDF, PNG, JPG, or WEBP file");
      return;
    }
    if (f.size > RECEIPT_MAX_BYTES) {
      setError("File is larger than 5MB");
      return;
    }
    setFile(f);
  }

  function uploadError(reason: string): string {
    if (reason === "too_large") return "File is larger than 5MB";
    if (reason === "unsupported_type") return "Unsupported file type";
    if (reason === "storage_unavailable") return "File storage is unavailable right now. Try again later.";
    return "Couldn't upload receipt. Try again.";
  }

  async function submit() {
    if (!file || !selectedBank) return;
    setError(null);
    setPending(true);
    try {
      // Step 1 — presigned PUT URL into the private receipts bucket.
      const presignRes = await fetch("/api/payments/b2b/receipt/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_id: orderId,
          filename: file.name,
          content_type: file.type,
          size: file.size
        })
      });
      const presign = await presignRes.json();
      if (!presign.ok) {
        setError(uploadError(presign.reason));
        return;
      }

      // Step 2 — upload bytes straight to R2.
      const putRes = await fetch(presign.upload_url, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file
      });
      if (!putRes.ok) {
        setError("Couldn't upload receipt. Try again.");
        return;
      }

      // Step 3 — record the receipt metadata.
      const recordRes = await fetch("/api/payments/b2b/receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_id: orderId,
          bank_account_id: selectedBank,
          payer_note: payerNote,
          key: presign.key,
          file_name: file.name,
          file_size: file.size,
          content_type: file.type
        })
      });
      const record = await recordRes.json();
      if (!record.ok) {
        setError(uploadError(record.reason));
        return;
      }
      onSubmitted();
    } catch {
      setError("Couldn't upload receipt. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard API can fail in insecure contexts — no-op.
    }
  }

  const active = accounts.find(a => a.id === selectedBank);

  return (
    <section className="bg-white border border-ink-200 rounded-xl p-6">
      <h2 className="font-display font-extrabold text-lg mb-1">Pay by bank transfer</h2>
      <p className="text-[13px] text-ink-600 mb-4">
        Wire <b>{rupees(total)}</b> to the account below, then upload the receipt. Your order will move to
        fulfillment only after our team verifies the payment.
      </p>

      {accounts.length > 1 && (
        <div className="flex gap-2 mb-4">
          {accounts.map(a => (
            <button
              key={a.id}
              type="button"
              onClick={() => setSelectedBank(a.id)}
              className={`px-3 py-1.5 rounded-pill text-[12px] font-bold ${
                a.id === selectedBank
                  ? "bg-b2b-500 text-white"
                  : "bg-b2b-50 text-b2b-500"
              }`}
            >
              {a.bank_name}
            </button>
          ))}
        </div>
      )}

      {active ? (
        <div className="rounded-md border border-ink-200 bg-b2b-50 p-4">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-9 h-9 bg-white rounded-md flex items-center justify-center text-b2b-500">
              <Building2 size={18} strokeWidth={1.75} />
            </div>
            <div>
              <div className="font-display font-bold text-sm">{active.bank_name}</div>
              {active.branch && <div className="text-[12px] text-ink-600">{active.branch}</div>}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            <FieldRow label="Beneficiary" value={active.beneficiary_name} onCopy={copy} />
            <FieldRow label="Account number" value={active.account_number} mono onCopy={copy} />
            <FieldRow label="IFSC" value={active.ifsc} mono onCopy={copy} />
            <FieldRow label="Reference" value={orderNo} mono onCopy={copy} />
          </dl>
          <p className="text-[12px] text-ink-600 mt-3">
            Use <b>{orderNo}</b> as the payment reference so we can match your transfer.
          </p>
        </div>
      ) : (
        <div className="text-sm text-ink-500">Loading bank details…</div>
      )}

      {/* Receipt upload */}
      <div className="mt-5">
        <label className="text-[12px] font-bold text-ink-600 uppercase tracking-wider">
          Payment receipt
        </label>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="mt-2 w-full p-5 border border-dashed border-ink-300 rounded-md bg-white text-center hover:border-b2b-500 transition-colors"
        >
          {file ? (
            <div className="inline-flex items-center gap-2 text-sm">
              <FileText size={18} strokeWidth={1.75} className="text-b2b-500" />
              <span className="font-bold">{file.name}</span>
              <span className="text-ink-500 text-[12px]">{(file.size / 1024).toFixed(0)} KB</span>
            </div>
          ) : (
            <>
              <Upload size={22} strokeWidth={1.75} className="mx-auto text-ink-500" />
              <div className="font-bold text-sm mt-2">Upload receipt</div>
              <div className="text-[12px] text-ink-500 mt-0.5">PDF, PNG, JPG, WEBP · up to 5 MB</div>
            </>
          )}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={e => pickFile(e.target.files?.[0] ?? null)}
        />
      </div>

      <div className="mt-3">
        <label className="text-[12px] font-bold text-ink-600 uppercase tracking-wider">
          Note for finance (optional)
        </label>
        <textarea
          value={payerNote}
          onChange={e => setPayerNote(e.target.value)}
          rows={3}
          maxLength={500}
          placeholder="UTR number, paying entity, GSTIN…"
          className="mt-1 w-full px-3 py-2 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-b2b-500"
        />
      </div>

      {error && <p className="text-danger-700 text-sm mt-3 font-semibold">{error}</p>}

      <div className="flex gap-2.5 mt-5">
        <button
          type="button"
          onClick={onBack}
          className="h-12 px-5 rounded-md border border-ink-300 font-semibold hover:bg-ink-100"
        >
          <ArrowLeft size={16} strokeWidth={1.75} className="inline mr-1" /> Back
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!file || !selectedBank || pending}
          className="flex-1 h-12 px-5 rounded-md bg-b2b-500 text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 hover:bg-navy-800"
        >
          {pending ? "Submitting…" : "Submit for verification"}
          {!pending && <ArrowRight size={16} strokeWidth={1.75} />}
        </button>
      </div>
    </section>
  );
}

function FieldRow({
  label,
  value,
  mono,
  onCopy
}: {
  label: string;
  value: string;
  mono?: boolean;
  onCopy: (v: string) => void;
}) {
  return (
    <div>
      <dt className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">{label}</dt>
      <dd className="flex items-center gap-2 mt-0.5">
        <span className={`font-semibold ${mono ? "font-mono" : ""}`}>{value}</span>
        <button
          type="button"
          onClick={() => onCopy(value)}
          className="text-ink-500 hover:text-b2b-500"
          aria-label={`Copy ${label}`}
        >
          <Copy size={13} strokeWidth={1.75} />
        </button>
      </dd>
    </div>
  );
}
