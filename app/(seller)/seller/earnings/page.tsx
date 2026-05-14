import { requireSeller, getSellerProfile } from "@/features/seller/auth";
import { EarningsReport } from "@/features/seller/components/EarningsReport";

export const dynamic = "force-dynamic";

export default async function SellerEarningsPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const profile = await getSellerProfile(auth.userId);
  const commissionPct = profile?.commission_pct ?? 12;

  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Earnings</h1>
      <EarningsReport commissionPct={commissionPct} />
    </div>
  );
}
