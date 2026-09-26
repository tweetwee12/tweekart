import Link from "next/link";
import { campaignAudience, listCampaigns } from "@/features/notifications/campaigns";
import { PushCampaignForm } from "@/features/admin/components/PushCampaignForm";
import { PushCampaignList, type CampaignListItem } from "@/features/admin/components/PushCampaignList";

export const dynamic = "force-dynamic";

export default async function AdminPushPage() {
  const [audience, campaigns] = await Promise.all([campaignAudience().then(a => a.length), listCampaigns()]);
  const items: CampaignListItem[] = campaigns.map(c => ({
    id: c.id,
    status: c.status,
    audience: c.audience,
    title: c.variants[0]?.title ?? "",
    titleB: c.variants[1]?.title ?? null,
    ab_mode: c.ab_mode,
    test_percent: c.test_percent,
    winner_variant: c.winner_variant,
    send_at: c.send_at,
    winner_send_at: c.winner_send_at,
    sent_count: c.sent_count,
    last_error: c.last_error
  }));
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">App push</h1>
        <p className="text-sm text-ink-600 mt-1">
          Send a coupon, flash sale or offer to everyone with the Tweekart app — now or at a set time, optionally as an A/B test. It also
          appears in their notification centre under Offers. Customers who turned offers off are skipped. Every send is audit-logged. See how
          each one did in{" "}
          <Link href="/admin/push/analytics" className="font-semibold text-orange-700 hover:underline">Push analytics</Link>.
        </p>
      </header>
      <PushCampaignList items={items} />
      <PushCampaignForm audience={audience} />
    </div>
  );
}
