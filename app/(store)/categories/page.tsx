import type { Metadata } from "next";
import { getCategoryTaxonomy } from "@/features/categories/server";
import { MobileCategoryBrowser } from "@/features/products/components/MobileCategoryBrowser";

export const metadata: Metadata = {
  title: "Categories",
  description: "Browse Tweekart by category — mobiles, electronics, appliances, home, fashion, groceries and more.",
  alternates: { canonical: "/categories" }
};

// Cookieless (getCategoryTaxonomy) → stays static / ISR.
export default async function CategoriesPage() {
  const mains = await getCategoryTaxonomy();
  return <MobileCategoryBrowser mains={mains} />;
}
