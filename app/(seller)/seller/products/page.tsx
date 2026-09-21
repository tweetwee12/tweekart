import Link from "next/link";
import { Plus } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { countProductsMissingPackage, listSellerProductsPage } from "@/features/seller/server";
import { PackageSizeBanner } from "@/features/seller/components/PackageSizeBanner";
import { ProductsTable } from "@/features/seller/components/ProductsTable";
import { ProductsToolbar } from "@/features/seller/components/ProductsToolbar";
import { Pagination } from "@/features/seller/components/Pagination";
import type { SellerApprovalStatus } from "@/features/seller/types";

export const dynamic = "force-dynamic";

const APPROVAL = new Set(["pending", "approved", "rejected"]);

export default async function SellerProductsPage({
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
  const status = (APPROVAL.has(statusRaw) ? statusRaw : "all") as SellerApprovalStatus | "all";
  const page = Math.max(1, Number(str("page")) || 1);
  const missingPackage = str("package") === "missing";

  const [result, missingCount] = await Promise.all([
    listSellerProductsPage(auth.userId, { q, status, page, missingPackage }),
    countProductsMissingPackage(auth.userId)
  ]);
  const disabled = auth.suspended;
  const hasFilters = q !== "" || status !== "all" || missingPackage;

  const params: Record<string, string> = {};
  if (q) params.q = q;
  if (status !== "all") params.status = status;
  if (missingPackage) params.package = "missing";

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Seller&apos;s products</h1>
        <Link
          href="/seller/products/new"
          aria-disabled={disabled}
          className={`h-11 px-4 inline-flex items-center gap-2 rounded-md font-semibold shadow-orange text-white text-sm ${
            disabled ? "bg-ink-300 pointer-events-none" : "bg-orange-500 hover:bg-orange-600"
          }`}
        >
          <Plus size={16} strokeWidth={1.75} /> Add product
        </Link>
      </div>

      <PackageSizeBanner count={missingCount} showLink={!missingPackage} />

      {missingPackage ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-700">
          <span>
            Showing products with <b>no package size</b>. Open each one, pick its box size and enter the packed weight.
          </span>
          <Link href="/seller/products" className="font-semibold text-orange-600 hover:text-orange-700">
            Show all products
          </Link>
        </div>
      ) : (
        <ProductsToolbar />
      )}

      {result.rows.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center">
          {hasFilters ? (
            <>
              <p className="font-display font-bold text-lg">No products match.</p>
              <p className="text-sm text-ink-500 mt-1">Try a different search or status.</p>
            </>
          ) : (
            <>
              <p className="font-display font-bold text-lg">No listings yet.</p>
              <p className="text-sm text-ink-500 mt-1">Add your first product to start selling.</p>
            </>
          )}
        </div>
      ) : (
        <>
          <ProductsTable products={result.rows} />
          <Pagination
            basePath="/seller/products"
            params={params}
            page={result.page}
            pageSize={result.pageSize}
            total={result.total}
          />
        </>
      )}
    </div>
  );
}
