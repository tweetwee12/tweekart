import { requireSeller } from "@/features/seller/auth";
import { PaymentsView } from "@/features/seller/components/PaymentsView";

export const dynamic = "force-dynamic";

export default async function SellerPaymentsPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;

  return <PaymentsView />;
}
