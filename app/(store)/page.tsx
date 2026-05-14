import { getHomeSections } from "@/features/cms/queries";
import { CmsRenderer } from "@/features/cms/components/CmsRenderer";

// ISR — homepage revalidates every 60s per spec.
export const revalidate = 60;

export default async function HomePage() {
  const sections = await getHomeSections();
  return (
    <div className="pb-12">
      <CmsRenderer sections={sections} />
    </div>
  );
}
