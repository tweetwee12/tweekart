import { headers } from "next/headers";
import { requireAgent } from "@/features/agent/auth";
import { getAgentAccount } from "@/features/agent/server";
import { CopyButton } from "@/features/agent/components/CopyButton";

export const dynamic = "force-dynamic";

export default async function AgentAccountPage() {
  const auth = await requireAgent();
  if (!auth.ok) return null;
  const acct = await getAgentAccount(auth.agent.user_id);

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "tweekart.com";
  const protocol = h.get("x-forwarded-proto") ?? "https";
  const baseUrl = `${protocol}://${host}`;
  const shareLink = `${baseUrl}/login?mode=signup&ref=${encodeURIComponent(acct.referral_code)}`;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Account</h1>
        <p className="text-sm text-ink-600 mt-1">
          Your agent profile and referral share link. Need to change your display name?{" "}
          <a href="mailto:agents@tweekart.com" className="text-orange-600 font-semibold hover:underline">
            agents@tweekart.com
          </a>
        </p>
      </header>

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">Profile</h2>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <dt className="text-ink-500">Display name</dt>
          <dd className="font-semibold">{acct.display_name || "—"}</dd>
          <dt className="text-ink-500">Email</dt>
          <dd>{acct.email ?? "—"}</dd>
          <dt className="text-ink-500">Commission</dt>
          <dd className="font-semibold tabular-nums">{acct.commission_pct}%</dd>
          <dt className="text-ink-500">Joined</dt>
          <dd>{acct.created_at ? new Date(acct.created_at).toLocaleDateString("en-IN") : "—"}</dd>
          <dt className="text-ink-500">Lifetime referrals</dt>
          <dd className="font-semibold tabular-nums">{acct.referrals_count.toLocaleString("en-IN")}</dd>
        </dl>
      </section>

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">Referral code</h2>
        <p className="text-[13px] text-ink-600 mt-1">
          Share this code with sellers you sign up. Every seller who applies with it is linked to you for life.
        </p>
        <div className="mt-4 flex items-center gap-3 flex-wrap">
          <div className="font-mono font-extrabold text-2xl bg-orange-50 text-orange-700 px-4 py-2.5 rounded-md tracking-wider">
            {acct.referral_code || "—"}
          </div>
          <CopyButton value={acct.referral_code} label="Copy code" />
        </div>
        <div className="mt-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600 mb-1">Share link</div>
          <div className="flex items-center gap-2">
            <input
              readOnly
              value={shareLink}
              className="flex-1 h-10 px-3 rounded-md border border-ink-200 text-sm font-mono bg-ink-100"
            />
            <CopyButton value={shareLink} label="Copy link" />
          </div>
        </div>
      </section>

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">Last withdrawal destination</h2>
        {acct.last_destination ? (
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <dt className="text-ink-500">Method</dt>
            <dd className="font-semibold">{acct.last_destination.kind === "upi" ? "UPI" : "Bank transfer"}</dd>
            {acct.last_destination.kind === "upi" ? (
              <>
                <dt className="text-ink-500">VPA</dt>
                <dd className="font-mono">{acct.last_destination.vpa}</dd>
              </>
            ) : (
              <>
                <dt className="text-ink-500">Beneficiary</dt>
                <dd className="font-semibold">{acct.last_destination.beneficiary_name}</dd>
                <dt className="text-ink-500">Account</dt>
                <dd className="font-mono">•••• {acct.last_destination.account_number.slice(-4)}</dd>
                <dt className="text-ink-500">IFSC</dt>
                <dd className="font-mono">{acct.last_destination.ifsc}</dd>
              </>
            )}
          </dl>
        ) : (
          <p className="text-sm text-ink-500 mt-2">No withdrawals yet.</p>
        )}
      </section>
    </div>
  );
}
