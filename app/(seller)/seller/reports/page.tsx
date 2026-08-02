import { requireSeller } from "@/features/seller/auth";
import { GrowthReportView } from "@/features/seller/components/GrowthReportView";

export const dynamic = "force-dynamic";

export default async function SellerReportsPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  return <GrowthReportView />;
}
