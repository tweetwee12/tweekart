import Link from "next/link";
import { listCategoriesWithStats } from "@/features/admin/server/categories";
import { listCategoryAttributes } from "@/features/admin/server/categoryAttributes";
import { CategoryManager } from "@/features/admin/components/CategoryManager";
import { CategoryAttributesManager } from "@/features/admin/components/CategoryAttributesManager";

export const dynamic = "force-dynamic";

export default async function AdminCategoriesPage() {
  const [categories, attributes] = await Promise.all([listCategoriesWithStats(), listCategoryAttributes()]);

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <header>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Categories</h1>
          <p className="text-sm text-ink-600 mt-1">
            Add categories and sub-categories, set each one&apos;s image and platform commission, and see how many
            products it holds. Commission is per category, not per seller — every product charges whatever its
            category&apos;s rate is, regardless of which seller listed it.
          </p>
          <p className="text-[13px] text-ink-600 mt-2">
            Sellers see this rate as the <b>platform charge</b> in the &ldquo;What you get per sale&rdquo; calculator when they add or edit a product,
            and see it cut from the sale price along with TCS and TDS; the buyer pays delivery. No GST is added on the charge. A change applies to
            orders placed afterwards; orders already placed keep their rate. Tax rates are in{" "}
            <Link href="/admin/finance" className="font-semibold text-orange-700 hover:underline">Finance → Rates</Link>.
          </p>
        </header>
        <CategoryManager rows={categories} />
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
