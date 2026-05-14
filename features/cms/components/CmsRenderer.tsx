import type { CmsSection } from "../types";
import { HeroBanner } from "./HeroBanner";
import { CategoryCards } from "./CategoryCards";
import { ProductRow } from "./ProductRow";
import { FlashSaleRow } from "./FlashSaleRow";
import { BrandSpotlight } from "./BrandSpotlight";
import { Testimonials } from "./Testimonials";
import { ServiceHighlights } from "./ServiceHighlights";

export function CmsRenderer({ sections }: { sections: CmsSection[] }) {
  return (
    <>
      {sections.map(s => {
        switch (s.kind) {
          case "hero":
            return <HeroBanner key={s.id} p={s.payload} />;
          case "category_strip":
            return <CategoryCards key={s.id} p={s.payload} />;
          case "product_row":
            // @ts-expect-error async RSC element
            return <ProductRow key={s.id} p={s.payload} />;
          case "flash_sale":
            // @ts-expect-error async RSC element
            return <FlashSaleRow key={s.id} p={s.payload} />;
          case "brand_spotlight":
            return <BrandSpotlight key={s.id} p={s.payload} />;
          case "testimonials":
            return <Testimonials key={s.id} p={s.payload} />;
          case "service_highlights":
            return <ServiceHighlights key={s.id} p={s.payload} />;
          default:
            return null;
        }
      })}
    </>
  );
}
