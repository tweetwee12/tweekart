import Link from "next/link";
import { listAdminOrders } from "@/features/admin/server";
import { OrdersAdminTable } from "@/features/admin/components/OrdersAdminTable";
import { ReturningParcelsPanel } from "@/features/admin/components/ReturningParcelsPanel";
import { listReturningParcels } from "@/features/shipping/tracking";

export const dynamic = "force-dynamic";

const STATUS_OPTIONS = ["", "placed", "confirmed", "packed", "shipped", "delivered", "cancelled", "verification_pending", "payment_verified", "pending_payment"];

export default async function AdminOrdersPage({
  searchParams
}: {
  searchParams: Promise<{ type?: string; status?: string; q?: string }>;
}) {
  const sp = await searchParams;
  const type = (sp.type as "b2c" | "b2b" | "all") ?? "all";
  const status = sp.status ?? "";
  const q = sp.q ?? "";

  const [rows, returning] = await Promise.all([
    listAdminOrders({ type, status: status || undefined, q: q || undefined }),
    // Never let the panel take the order list down with it.
    listReturningParcels().catch(e => {
      console.error("returning_parcels_failed", e instanceof Error ? e.message : e);
      return [];
    })
  ]);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Orders</h1>
        <p className="text-sm text-ink-600 mt-1">
          Filter by type and status. Manual status overrides require a reason and are audit-logged.
        </p>
      </header>

      <ReturningParcelsPanel parcels={returning} />

      <form className="flex flex-wrap gap-3 items-end bg-white border border-ink-200 rounded-xl p-3">
        <FormField label="Type">
          <select name="type" defaultValue={type} className={input()}>
            <option value="all">All</option>
            <option value="b2c">B2C</option>
            <option value="b2b">B2B</option>
          </select>
        </FormField>
        <FormField label="Status">
          <select name="status" defaultValue={status} className={input()}>
            {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s || "All"}</option>)}
          </select>
        </FormField>
        <FormField label="Search order #">
          <input name="q" defaultValue={q} placeholder="TK-…" className={input()} />
        </FormField>
        <button type="submit" className="h-10 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600">
          Filter
        </button>
        <Link href="/admin/orders" className="h-10 px-4 inline-flex items-center text-[13px] font-bold text-ink-600 hover:text-ink-900">
          Reset
        </Link>
      </form>

      <OrdersAdminTable rows={rows as Parameters<typeof OrdersAdminTable>[0]["rows"]} />
    </div>
  );
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">{label}</div>
      <div className="mt-1">{children}</div>
    </div>
  );
}
function input() {
  return "h-10 px-3 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500 bg-white";
}
