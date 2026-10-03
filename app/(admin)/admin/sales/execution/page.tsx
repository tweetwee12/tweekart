import AdminSalesPage from "../page";
import type { RawParams } from "@/features/admin/sales-query";

export const dynamic = "force-dynamic";

/**
 * /admin/sales/execution — the Sales page opened on its Execution sheet tab,
 * so the GST sheet has its own address and its own entry in the admin rail.
 */
export default async function SalesExecutionPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const sp = await searchParams;
  return AdminSalesPage({ searchParams: Promise.resolve({ ...sp, tab: "execution" }) });
}
