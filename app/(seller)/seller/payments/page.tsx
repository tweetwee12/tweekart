import { requireSeller, getSellerProfile } from "@/features/seller/auth";
import { PaymentsView } from "@/features/seller/components/PaymentsView";

export const dynamic = "force-dynamic";

export default async function SellerPaymentsPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const profile = await getSellerProfile(auth.userId);
  const commissionPct = profile?.commission_pct ?? 12;

  return <PaymentsView commissionPct={commissionPct} />;
}
