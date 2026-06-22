import { FilterControls } from "./FilterControls";

type Facet = { slug: string; name: string };

// Desktop sidebar. Mobile uses MobileFilterBar (sticky Sort/Filter sheets).
export function FilterRail({ categories, brands }: { categories: Facet[]; brands: Facet[] }) {
  return (
    <aside className="hidden md:block w-60 shrink-0">
      <div className="bg-white border border-ink-200 rounded-lg px-4">
        <FilterControls categories={categories} brands={brands} />
      </div>
    </aside>
  );
}
