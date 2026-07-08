import Link from "next/link";
import { BadgeCheck, MapPin, Mail, Phone, User, Clock } from "lucide-react";
import { requireB2BUser } from "@/features/b2b/auth";
import { getBuyerAccount, getDashboardSummary } from "@/features/b2b/portal";
import { listAddresses } from "@/features/addresses/server";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function B2BAccountPage() {
  const auth = await requireB2BUser();
  if (!auth.ok) return null;
  const [acct, addresses, summary] = await Promise.all([
    getBuyerAccount(auth.userId),
    listAddresses(auth.userId),
    getDashboardSummary(auth.userId)
  ]);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Account</h1>
        <p className="text-sm text-ink-600 mt-1">
          Spend overview, business profile, account manager contact, and delivery addresses for B2B orders.
        </p>
      </header>

      {/* Profile */}
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">Business profile</h2>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <dt className="text-ink-500">Email</dt>
          <dd className="font-semibold">{acct.email ?? "—"}</dd>
          <dt className="text-ink-500">Verification</dt>
          <dd>
            {acct.verified ? (
              <span className="inline-flex items-center gap-1 text-success-700 font-semibold">
                <BadgeCheck size={14} strokeWidth={2} /> Verified
              </span>
            ) : (
              <span className="text-warning-700 font-semibold">Pending</span>
            )}
          </dd>
          <dt className="text-ink-500">Status</dt>
          <dd>
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
              acct.status === "active" ? "bg-success-50 text-success-700" :
              acct.status === "suspended" ? "bg-danger-50 text-danger-700" : "bg-warning-50 text-warning-700"
            }`}>{acct.status}</span>
          </dd>
          <dt className="text-ink-500">Joined</dt>
          <dd>{acct.joined_at ? new Date(acct.joined_at).toLocaleDateString("en-IN") : "—"}</dd>
          <dt className="text-ink-500">Referred by</dt>
          <dd className="font-mono">{acct.referral_code ?? "—"}</dd>
        </dl>
        <p className="text-[12px] text-ink-500 mt-4">
          Need to update business name, GSTIN, or PAN? Email{" "}
          <a className="text-orange-600 font-semibold hover:underline" href="mailto:b2b@tweekart.com">b2b@tweekart.com</a>.
        </p>
      </section>

      {/* Stats */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Kpi label="Spend this month" value={rupees(summary.spend_month)} />
        <Kpi label="Spend this quarter" value={rupees(summary.spend_quarter)} />
        <Kpi label="Lifetime orders" value={acct.orders_count.toLocaleString("en-IN")} />
        <Kpi label="Lifetime value" value={rupees(acct.lifetime_value)} />
      </section>

      {/* Awaiting payment verification */}
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <Clock size={18} strokeWidth={1.75} className="text-warning-700" />
          Awaiting payment verification
        </h2>
        {summary.pending_orders.length === 0 ? (
          <p className="text-sm text-ink-500 mt-3">No orders waiting on verification.</p>
        ) : (
          <ul className="divide-y divide-ink-100 mt-3">
            {summary.pending_orders.map(o => (
              <li key={o.id} className="py-2.5 flex justify-between items-center text-sm">
                <Link
                  href={`/b2b/orders/${o.id}/invoice`}
                  className="font-mono text-[12px] text-ink-700 hover:text-orange-600"
                >
                  {o.order_no}
                </Link>
                <div className="font-bold tabular-nums">{rupees(o.total)}</div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Account manager */}
      {acct.account_manager && (
        <section className="bg-white border border-ink-200 rounded-xl p-5">
          <h2 className="font-display font-extrabold text-base">Your account manager</h2>
          <div className="mt-3 flex items-start gap-4">
            <div className="w-12 h-12 rounded-pill bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
              <User size={22} strokeWidth={1.75} />
            </div>
            <div className="flex-1">
              <div className="font-semibold">{acct.account_manager.name}</div>
              <div className="text-[13px] text-ink-600 flex flex-wrap gap-x-4 gap-y-1 mt-1">
                <a href={`mailto:${acct.account_manager.email}`} className="inline-flex items-center gap-1.5 hover:text-orange-600">
                  <Mail size={14} strokeWidth={1.75} /> {acct.account_manager.email}
                </a>
                <a href={`tel:${acct.account_manager.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 hover:text-orange-600">
                  <Phone size={14} strokeWidth={1.75} /> {acct.account_manager.phone}
                </a>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Addresses */}
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <header className="flex items-center justify-between">
          <h2 className="font-display font-extrabold text-base flex items-center gap-2">
            <MapPin size={18} strokeWidth={1.75} className="text-orange-600" />
            Delivery addresses
          </h2>
          <Link href="/account/addresses" className="text-[13px] font-semibold text-orange-600 hover:text-orange-700">
            Manage →
          </Link>
        </header>
        {addresses.length === 0 ? (
          <p className="text-sm text-ink-500 mt-3">
            No addresses saved.{" "}
            <Link href="/account/addresses" className="text-orange-600 font-semibold hover:underline">Add one →</Link>
          </p>
        ) : (
          <ul className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
            {addresses.map(a => (
              <li key={a.id} className="border border-ink-200 rounded-lg p-3 text-sm leading-relaxed">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-orange-700 bg-orange-50 px-2 py-0.5 rounded-pill">{a.label}</span>
                  {a.is_default && (
                    <span className="text-[11px] font-bold uppercase tracking-wider text-success-700 bg-success-50 px-2 py-0.5 rounded-pill">Default</span>
                  )}
                </div>
                <div className="font-semibold mt-1.5">{a.name}</div>
                <div className="text-ink-700">{a.line1}{a.line2 ? `, ${a.line2}` : ""}</div>
                <div className="text-ink-700">{a.city}, {a.state} {a.pincode}</div>
                <div className="text-ink-500 text-[12px] mt-0.5">{a.phone}</div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="text-[12px] font-bold uppercase tracking-wider text-ink-600">{label}</div>
      <div className="font-display font-extrabold text-2xl md:text-3xl tracking-tight mt-2 tabular-nums text-navy-800">
        {value}
      </div>
    </div>
  );
}
