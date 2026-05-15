import Link from "next/link";
import { listB2BApplications } from "@/features/admin/server";
import { B2BApplicationsTable } from "@/features/admin/components/B2BApplicationsTable";

export const dynamic = "force-dynamic";

const TABS: Array<{ value: "pending" | "verified" | "all"; label: string }> = [
  { value: "pending", label: "Pending" },
  { value: "verified", label: "Verified" },
  { value: "all", label: "All" }
];

export default async function AdminB2BPage({
  searchParams
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const status = (sp.status as "pending" | "verified" | "all") ?? "pending";
  const rows = await listB2BApplications(status);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">B2B applications</h1>
        <p className="text-sm text-ink-600 mt-1">
          Verify business buyers before they can access wholesale pricing. Rejecting downgrades the
          account back to a regular customer. Every decision is audit-logged.
        </p>
      </header>

      <nav className="flex gap-1 border-b border-ink-200">
        {TABS.map(t => {
          const active = status === t.value;
          return (
            <Link
              key={t.value}
              href={`/admin/b2b?status=${t.value}`}
              className={`px-4 py-2 text-[13px] font-bold border-b-2 -mb-px ${
                active ? "border-orange-500 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-700"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      <B2BApplicationsTable rows={rows} />
    </div>
  );
}
