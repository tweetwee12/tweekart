import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";
import { getFilterFacets, listAllProductSlugs } from "@/features/products/queries";

// Static public storefront routes worth indexing (role-gated panels, account,
// checkout, and login are excluded — see robots.ts).
const STATIC_PATHS = [
  "/",
  "/products",
  "/about",
  "/contact",
  "/blog",
  "/press",
  "/careers",
  "/terms",
  "/privacy",
  "/returns",
  "/shipping",
  "/buyer-protection"
];

export const revalidate = 3600; // regenerate the sitemap hourly

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // The sitemap is prerendered at build time, so a DB blip must not fail the
  // deploy — fall back to the static routes and let ISR fill in the rest.
  const [facets, products] = await Promise.all([getFilterFacets(), listAllProductSlugs()]).catch(
    (err: unknown) => {
      console.error("sitemap: DB unavailable, emitting static routes only", err);
      return [{ categories: [] }, []] as const;
    }
  );
  const now = new Date();

  const staticEntries: MetadataRoute.Sitemap = STATIC_PATHS.map(path => ({
    url: `${SITE_URL}${path}`,
    lastModified: now,
    changeFrequency: path === "/" ? "daily" : "weekly",
    priority: path === "/" ? 1 : 0.6
  }));

  const categoryEntries: MetadataRoute.Sitemap = facets.categories.map(c => ({
    url: `${SITE_URL}/category/${c.slug}`,
    lastModified: now,
    changeFrequency: "daily",
    priority: 0.8
  }));

  const productEntries: MetadataRoute.Sitemap = products.map(p => ({
    url: `${SITE_URL}/products/${p.slug}`,
    lastModified: p.updatedAt ? new Date(p.updatedAt) : now,
    changeFrequency: "weekly",
    priority: 0.7
  }));

  return [...staticEntries, ...categoryEntries, ...productEntries];
}
