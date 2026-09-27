import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { listSellerOrdersPage } from "@/features/seller/server";
import { OrdersTable } from "@/features/seller/components/OrdersTable";
import { OrdersToolbar } from "@/features/seller/components/OrdersToolbar";
import { Pagination } from "@/features/seller/components/Pagination";
import type { SellerOrderStatus } from "@/features/seller/types";
import { isEkartConfigured } from "@/lib/ekart";

export const dynamic = "force-dynamic";

const ORDER_STATUS = new Set(["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"]);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export default async function SellerOrdersPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await requireSeller();
  if (!auth.ok) return null;

  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const q = str("q").trim();
  const statusRaw = str("status");
  const status = (ORDER_STATUS.has(statusRaw) ? statusRaw : "all") as SellerOrderStatus | "all";
  const from = isDate(str("from")) ? str("from") : "";
  const to = isDate(str("to")) ? str("to") : "";
  const page = Math.max(1, Number(str("page")) || 1);

  const result = await listSellerOrdersPage(auth.userId, { q, status, from, to, page });
  const hasFilters = q !== "" || status !== "all" || from !== "" || to !== "";

  const params: Record<string, string> = {};
  if (q) params.q = q;
  if (status !== "all") params.status = status;
  if (from) params.from = from;
  if (to) params.to = to;

  const exportQs = new URLSearchParams(params).toString();
  const exportHref = `/api/seller/orders/export${exportQs ? `?${exportQs}` : ""}`;
  // Labels for everything the current filters match. Ticking rows in the table
  // instead produces an `ids=` link — see OrdersTable.
  const labelsHref = `/seller/orders/labels${exportQs ? `?${exportQs}` : ""}`;
  // With Ekart connected, the courier label is Ekart's; ours is a packing slip.
  const courierManaged = isEkartConfigured();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Orders</h1>
        {result.total > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={exportHref}
              download
              className="h-10 px-3 inline-flex items-center gap-1.5 rounded-md border border-ink-200 text-sm font-semibold text-ink-700 hover:bg-ink-100"
            >
              <Download size={16} strokeWidth={1.75} /> Export CSV
            </a>
            {courierManaged ? (
              <>
                <Link
                  href={labelsHref}
                  className="h-10 px-3 inline-flex items-center gap-1.5 rounded-md border border-ink-200 text-sm font-semibold text-ink-700 hover:bg-ink-100"
                >
                  Packing slips
                </Link>
                {/* Every parcel booked and waiting for Ekart to collect it. */}
                <a
                  href="/api/seller/shipments/labels"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-10 px-3 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600"
                >
                  <Printer size={16} strokeWidth={1.75} /> Ekart labels
                </a>
              </>
            ) : (
              <Link
                href={labelsHref}
                className="h-10 px-3 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600"
              >
                <Printer size={16} strokeWidth={1.75} /> Shipping labels
              </Link>
            )}
          </div>
        )}
      </div>
      <p className="text-sm text-ink-600">
        Showing orders containing seller&apos;s products. The delivery address is on the shipping label, not in this
        list — tick the orders you are packing and print their labels together.
      </p>

      <OrdersToolbar />

      {result.rows.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-ink-500 text-sm">
          {hasFilters ? "No orders match these filters." : "No orders yet."}
        </div>
      ) : (
        <>
          <OrdersTable items={result.rows} suspended={auth.suspended} courierManaged={courierManaged} />
          <Pagination
            basePath="/seller/orders"
            params={params}
            page={result.page}
            pageSize={result.pageSize}
            total={result.total}
            windowed={result.windowed}
          />
        </>
      )}
    </div>
  );
}
