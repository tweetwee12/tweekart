"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownToLine } from "lucide-react";
import type { CoinSummary, WithdrawalDestination, WithdrawalRequest } from "../types";
import { DataCard, DataCardList, DataCardHeader, DataCardRow } from "@/components/DataCard";

const MIN_AMOUNT = 100;

export function WithdrawalForm({ summary }: { summary: CoinSummary }) {
  const router = useRouter();
  const [history, setHistory] = useState<WithdrawalRequest[]>([]);
  const [kind, setKind] = useState<"upi" | "bank">("upi");
  const [amount, setAmount] = useState<number | "">("");
  const [vpa, setVpa] = useState("");
  const [bank, setBank] = useState({ account_number: "", ifsc: "", beneficiary_name: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    void (async () => {
      const r = await fetch("/api/agent/withdrawals");
      const data = await r.json();
      setHistory(data.items ?? []);
    })();
  }, []);

  function buildDestination(): WithdrawalDestination | null {
    if (kind === "upi") {
      if (!/^[\w.\-]{2,}@[\w.\-]{2,}$/.test(vpa.trim())) {
        setErrors(e => ({ ...e, vpa: "Enter a valid UPI VPA" }));
        return null;
      }
      return { kind: "upi", vpa: vpa.trim() };
    }
    const next: Record<string, string> = {};
    if (!/^\d{9,18}$/.test(bank.account_number)) next.account_number = "9–18 digits";
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bank.ifsc.toUpperCase())) next.ifsc = "Enter a valid IFSC";
    if (!bank.beneficiary_name.trim()) next.beneficiary_name = "Required";
    if (Object.keys(next).length) {
      setErrors(prev => ({ ...prev, ...next }));
      return null;
    }
    return { kind: "bank", ...bank, ifsc: bank.ifsc.toUpperCase() };
  }

  async function submit() {
    setErrors({});
    setServerError(null);
    const amt = typeof amount === "number" ? amount : 0;
    if (amt < MIN_AMOUNT) {
      setErrors(e => ({ ...e, amount: `Minimum withdrawal is ${MIN_AMOUNT} coins` }));
      return;
    }
    if (amt > summary.confirmed_balance) {
      setErrors(e => ({ ...e, amount: `Above your available balance (${summary.confirmed_balance.toLocaleString("en-IN")})` }));
      return;
    }
    const dest = buildDestination();
    if (!dest) return;

    setPending(true);
    const res = await fetch("/api/agent/withdrawals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: amt, destination: dest })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      setServerError(
        data.reason === "insufficient_balance"
          ? "You don't have enough confirmed coins"
          : data.reason === "pending_exists"
          ? "You already have a pending withdrawal — wait for it to be approved"
          : data.reason === "min_amount"
          ? `Minimum withdrawal is ${MIN_AMOUNT} coins`
          : "Couldn't submit withdrawal"
      );
      return;
    }
    setAmount("");
    setVpa("");
    setBank({ account_number: "", ifsc: "", beneficiary_name: "" });
    router.refresh();
    // Refetch history.
    const r = await fetch("/api/agent/withdrawals");
    const list = await r.json();
    setHistory(list.items ?? []);
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-ink-200 rounded-xl p-6">
        <div className="flex items-center gap-2 mb-1">
          <ArrowDownToLine size={18} strokeWidth={1.75} className="text-orange-600" />
          <h2 className="font-display font-extrabold text-lg">Request a withdrawal</h2>
        </div>
        <p className="text-[13px] text-ink-600 mb-4">
          Available balance: <b className="text-ink-900">{summary.confirmed_balance.toLocaleString("en-IN")} coins</b>.
          Pending coins (not yet confirmed) can&apos;t be withdrawn yet.
        </p>

        <div className="flex gap-2 mb-4">
          {(["upi", "bank"] as const).map(k => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setKind(k);
                setErrors({});
              }}
              className={`px-4 h-9 rounded-pill text-[13px] font-bold ${
                kind === k ? "bg-orange-500 text-white" : "bg-orange-50 text-orange-700"
              }`}
            >
              {k === "upi" ? "UPI" : "Bank transfer"}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (coins)" error={errors.amount}>
            <input
              type="number"
              min={MIN_AMOUNT}
              max={summary.confirmed_balance}
              value={amount}
              onChange={e => setAmount(e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
              className={input(!!errors.amount)}
              placeholder={`Min ${MIN_AMOUNT}`}
            />
          </Field>

          {kind === "upi" && (
            <Field label="UPI VPA" error={errors.vpa}>
              <input
                value={vpa}
                onChange={e => setVpa(e.target.value)}
                placeholder="name@bank"
                className={input(!!errors.vpa)}
              />
            </Field>
          )}

          {kind === "bank" && (
            <>
              <Field label="Beneficiary name" error={errors.beneficiary_name}>
                <input
                  value={bank.beneficiary_name}
                  onChange={e => setBank(b => ({ ...b, beneficiary_name: e.target.value }))}
                  className={input(!!errors.beneficiary_name)}
                />
              </Field>
              <Field label="Account number" error={errors.account_number}>
                <input
                  value={bank.account_number}
                  onChange={e => setBank(b => ({ ...b, account_number: e.target.value.replace(/\D/g, "") }))}
                  inputMode="numeric"
                  className={input(!!errors.account_number)}
                />
              </Field>
              <Field label="IFSC" error={errors.ifsc}>
                <input
                  value={bank.ifsc}
                  onChange={e => setBank(b => ({ ...b, ifsc: e.target.value.toUpperCase() }))}
                  maxLength={11}
                  className={input(!!errors.ifsc)}
                />
              </Field>
            </>
          )}
        </div>

        {serverError && <p className="text-danger-700 text-sm mt-3 font-semibold">{serverError}</p>}

        <button
          type="button"
          onClick={submit}
          disabled={pending}
          className="mt-4 h-12 px-5 rounded-md bg-orange-500 text-white font-semibold shadow-orange disabled:opacity-50 hover:bg-orange-600"
        >
          {pending ? "Submitting…" : "Request withdrawal"}
        </button>
      </section>

      <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
        <header className="px-5 py-3 border-b border-ink-100">
          <h2 className="font-display font-extrabold text-base">Withdrawal history</h2>
        </header>
        {/* Mobile: stacked cards */}
        <div className="md:hidden p-4 flex flex-col gap-3">
          {history.length === 0 && <p className="text-center py-2 text-sm text-ink-500">No withdrawals yet.</p>}
          {history.map(w => (
            <DataCard key={`m-${w.id}`}>
              <DataCardHeader trailing={<WithdrawalStatusBadge status={w.status} />}>
                <div className="font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>{w.amount.toLocaleString("en-IN")} coins</div>
                <div className="text-[11px] text-ink-500">{new Date(w.requested_at).toLocaleDateString("en-IN")}</div>
              </DataCardHeader>
              <DataCardRow label="Destination">
                {w.destination.kind === "upi" ? (
                  <>UPI · <span className="font-mono">{w.destination.vpa}</span></>
                ) : (
                  <>Bank · <span className="font-mono">{w.destination.account_number}</span></>
                )}
              </DataCardRow>
              <DataCardRow label="UTR / note">
                {w.utr ? <span className="font-mono">{w.utr}</span> : w.reviewer_note ?? "—"}
              </DataCardRow>
            </DataCard>
          ))}
        </div>
        {/* Desktop: table */}
        <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Date</th>
              <th className="text-left px-4 py-2.5">Destination</th>
              <th className="text-right px-4 py-2.5">Amount</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-left px-4 py-2.5">UTR / note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {history.length === 0 && (
              <tr>
                <td colSpan={5} className="text-center py-6 text-sm text-ink-500">
                  No withdrawals yet.
                </td>
              </tr>
            )}
            {history.map(w => (
              <tr key={w.id}>
                <td className="px-4 py-2.5 text-[13px] text-ink-600">{new Date(w.requested_at).toLocaleDateString("en-IN")}</td>
                <td className="px-4 py-2.5 text-[13px]">
                  {w.destination.kind === "upi" ? (
                    <>
                      UPI · <span className="font-mono">{w.destination.vpa}</span>
                    </>
                  ) : (
                    <>
                      Bank · <span className="font-mono">{w.destination.account_number}</span>
                    </>
                  )}
                </td>
                <td
                  className="px-4 py-2.5 text-right font-bold"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {w.amount.toLocaleString("en-IN")} coins
                </td>
                <td className="px-4 py-2.5">
                  <WithdrawalStatusBadge status={w.status} />
                </td>
                <td className="px-4 py-2.5 text-[12px] text-ink-600">
                  {w.utr ? <span className="font-mono">{w.utr}</span> : w.reviewer_note ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>
    </div>
  );
}

function WithdrawalStatusBadge({ status }: { status: WithdrawalRequest["status"] }) {
  const map = {
    pending: { bg: "bg-warning-50", text: "text-warning-700", label: "Pending" },
    approved: { bg: "bg-info-50", text: "text-info-700", label: "Approved" },
    paid: { bg: "bg-success-50", text: "text-success-700", label: "Paid" },
    rejected: { bg: "bg-danger-50", text: "text-danger-700", label: "Rejected" }
  } as const;
  const s = map[status];
  return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${s.bg} ${s.text}`}>{s.label}</span>;
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">{label}</label>
      <div className="mt-1">{children}</div>
      {error && <p className="text-danger-700 text-xs mt-1 font-semibold">{error}</p>}
    </div>
  );
}

function input(hasError: boolean) {
  return `w-full h-10 px-3 rounded-md border text-sm font-ui outline-none focus:border-orange-500 ${
    hasError ? "border-danger-500" : "border-ink-200"
  }`;
}
