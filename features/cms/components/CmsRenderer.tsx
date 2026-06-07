import type { CmsSection } from "../types";
import { HeroBanner } from "./HeroBanner";
import { CategoryCards } from "./CategoryCards";
import { ProductRow } from "./ProductRow";
import { CategoryProductRow } from "./CategoryProductRow";
import { FlashSaleRow } from "./FlashSaleRow";
import { BrandSpotlight } from "./BrandSpotlight";
import { Testimonials } from "./Testimonials";
import { ServiceHighlights } from "./ServiceHighlights";
import { DualBanner } from "./DualBanner";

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
            return <ProductRow key={s.id} p={s.payload} />;
          case "category_products":
            return <CategoryProductRow key={s.id} p={s.payload} />;
          case "flash_sale":
            return <FlashSaleRow key={s.id} p={s.payload} />;
          case "brand_spotlight":
            return <BrandSpotlight key={s.id} p={s.payload} />;
          case "testimonials":
            return <Testimonials key={s.id} p={s.payload} />;
          case "service_highlights":
            return <ServiceHighlights key={s.id} p={s.payload} />;
          case "dual_banner":
            return <DualBanner key={s.id} p={s.payload} />;
          default:
            return null;
        }
      })}
    </>
  );
}
