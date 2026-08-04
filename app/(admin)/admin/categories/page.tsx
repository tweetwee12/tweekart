import { listCategoryCommissions } from "@/features/admin/server/categoryCommission";
import { CategoryCommissionTable } from "@/features/admin/components/CategoryCommissionTable";

export const dynamic = "force-dynamic";

export default async function AdminCategoriesPage() {
  const categories = await listCategoryCommissions();

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Category commissions</h1>
        <p className="text-sm text-ink-600 mt-1">
          Platform commission is set per category, not per seller — every product charges whatever its
          category&apos;s rate is, regardless of which seller listed it.
        </p>
      </header>
      <CategoryCommissionTable categories={categories} />
    </div>
  );
}
