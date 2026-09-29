import { getHomePage } from "@/features/cms/queries";
import { CmsRenderer } from "@/features/cms/components/CmsRenderer";
import { AllProductsSection } from "@/features/cms/components/AllProductsSection";
import { JsonLd } from "@/components/JsonLd";
import { SITE_URL, SITE_NAME, absoluteUrl } from "@/lib/seo";

// ISR — homepage revalidates every 60s per spec.
export const revalidate = 60;

const organizationLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: SITE_NAME,
  url: SITE_URL,
  logo: absoluteUrl("/tweekart-logo.png"),
  description: "India's online shopping platform — get all your favorite products in one place, from sellers across India, with tracked delivery and easy returns."
};

const websiteLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: SITE_NAME,
  url: SITE_URL,
  potentialAction: {
    "@type": "SearchAction",
    target: { "@type": "EntryPoint", urlTemplate: `${SITE_URL}/products?q={search_term_string}` },
    "query-input": "required name=search_term_string"
  }
};

export default async function HomePage() {
  // `mode.enabled` is the CMS switch "Show all products on the home page":
  // getHomePage() has already reduced `sections` to the kept kinds, and
  // the flat product feed goes below them. See features/cms/home-mode.ts.
  const { mode, sections } = await getHomePage();
  return (
    <div className="pb-12">
      <JsonLd data={[organizationLd, websiteLd]} />
      <CmsRenderer sections={sections} />
      {mode.enabled && <AllProductsSection mode={mode} />}
    </div>
  );
}
