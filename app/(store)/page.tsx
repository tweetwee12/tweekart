import { getHomeSections } from "@/features/cms/queries";
import { CmsRenderer } from "@/features/cms/components/CmsRenderer";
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
  description: "India's online shopping platform — get all your favorite products in one place, tested, certified, and warrantied."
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
  const sections = await getHomeSections();
  return (
    <div className="pb-12">
      <JsonLd data={[organizationLd, websiteLd]} />
      <CmsRenderer sections={sections} />
    </div>
  );
}
