import type { Metadata } from "next";
import { getCategoryBrowse } from "@/features/products/queries";
import { MobileCategoryBrowser } from "@/features/products/components/MobileCategoryBrowser";

export const metadata: Metadata = {
  title: "Categories",
  description: "Browse Tweekart electronics by category — monitors, graphics cards, keyboards, cabinets, printers and more.",
  alternates: { canonical: "/categories" }
};

// Cookieless (getCategoryBrowse) → stays static / ISR.
export default async function CategoriesPage() {
  const data = await getCategoryBrowse();
  return <MobileCategoryBrowser data={data} />;
}
