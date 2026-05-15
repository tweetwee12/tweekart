import Link from "next/link";
import { listAdminReturns, type ReturnStatus } from "@/features/admin/server";
import { ReturnsWorkflow } from "@/features/admin/components/ReturnsWorkflow";

export const dynamic = "force-dynamic";

const TABS: Array<{ value: ReturnStatus | "all"; label: string }> = [
  { value: "requested", label: "Requested" },
  { value: "approved",  label: "Approved" },
  { value: "received",  label: "Received" },
  { value: "refunded",  label: "Refunded" },
  { value: "rejected",  label: "Rejected" },
  { value: "all",       label: "All" }
];

export default async function AdminReturnsPage({
  searchParams
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const status = (sp.status as ReturnStatus | "all" | undefined) ?? "requested";
  const rows = await listAdminReturns(status);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Returns & refunds</h1>
        <p className="text-sm text-ink-600 mt-1">
          Buyer return flow: <b>requested</b> → approve (locks refund amount) → <b>received</b> at
          warehouse → issue <b>refund</b>. Issuing a refund also marks the order as refunded.
          Every step is audit-logged.
        </p>
      </header>

      <nav className="flex gap-1 border-b border-ink-200">
        {TABS.map(t => {
          const active = status === t.value;
          return (
            <Link
              key={t.value}
              href={`/admin/returns?status=${t.value}`}
              className={`px-4 py-2 text-[13px] font-bold border-b-2 -mb-px ${
                active ? "border-orange-500 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-700"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      <ReturnsWorkflow rows={rows} />
    </div>
  );
}
