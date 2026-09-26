import { requireSeller } from "@/features/seller/auth";
import { SellerFinanceView } from "@/features/seller/components/SellerFinanceView";

export const dynamic = "force-dynamic";

// The seller wallet (migration 083). The older PaymentsView (earnings from
// seller_payable_amount) is kept only for its CSV export route.
export default async function SellerPaymentsPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;

  return <SellerFinanceView />;
}
