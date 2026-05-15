import { requireSeller } from "@/features/seller/auth";
import { getSellerAccount } from "@/features/seller/server";
import { BankAccountCard } from "@/features/seller/components/BankAccountCard";

export const dynamic = "force-dynamic";

export default async function SellerAccountPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const acct = await getSellerAccount(auth.userId);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Account</h1>
        <p className="text-sm text-ink-600 mt-1">
          Your business profile and the bank account we&apos;ll send payouts to.
          Updates take effect from the next payout cycle.
        </p>
      </header>

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">Business profile</h2>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <dt className="text-ink-500">Business name</dt>
          <dd className="font-semibold">{acct.business_name || "—"}</dd>
          <dt className="text-ink-500">Email</dt>
          <dd>{acct.email ?? "—"}</dd>
          <dt className="text-ink-500">GSTIN</dt>
          <dd className="font-mono">{acct.gst_number ?? "—"}</dd>
          <dt className="text-ink-500">Commission</dt>
          <dd className="font-semibold tabular-nums">{acct.commission_pct}%</dd>
          <dt className="text-ink-500">Status</dt>
          <dd>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
                acct.status === "active" ? "bg-success-50 text-success-700" :
                acct.status === "suspended" ? "bg-danger-50 text-danger-700" :
                "bg-warning-50 text-warning-700"
              }`}
            >
              {acct.status}
            </span>
          </dd>
        </dl>
        <p className="text-[12px] text-ink-500 mt-4">
          Need to update your business name, GSTIN, or pickup address? Contact{" "}
          <a className="text-orange-600 font-semibold hover:underline" href="mailto:sellers@tweekart.com">
            sellers@tweekart.com
          </a>.
        </p>
      </section>

      <BankAccountCard initial={acct.bank_account} />
    </div>
  );
}
