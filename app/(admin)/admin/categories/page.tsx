import { listCategoryCommissions } from "@/features/admin/server/categoryCommission";
import { listCategoryAttributes } from "@/features/admin/server/categoryAttributes";
import { CategoryCommissionTable } from "@/features/admin/components/CategoryCommissionTable";
import { CategoryAttributesManager } from "@/features/admin/components/CategoryAttributesManager";

export const dynamic = "force-dynamic";

export default async function AdminCategoriesPage() {
  const [categories, attributes] = await Promise.all([listCategoryCommissions(), listCategoryAttributes()]);

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <header>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Categories</h1>
          <p className="text-sm text-ink-600 mt-1">
            Platform commission is set per category, not per seller — every product charges whatever its
            category&apos;s rate is, regardless of which seller listed it.
          </p>
        </header>
        <CategoryCommissionTable categories={categories} />
      </section>

      <section className="space-y-3">
        <header>
          <h2 className="font-display font-extrabold text-xl tracking-tight">Variant attributes</h2>
        </header>
        <CategoryAttributesManager
          rows={attributes}
          categories={categories.map(c => ({ id: c.id, name: c.name }))}
        />
      </section>
    </div>
  );
}
