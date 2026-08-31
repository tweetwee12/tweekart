import Link from "next/link";
import type { DualBannerPayload } from "../types";
import { Carousel } from "./Carousel";

// Homepage promo-banner slider: auto-rotating 2:1 banners (same ratio on mobile
// and desktop). Managed in the admin CMS via PromoBannerManager. Kept under the
// legacy `dual_banner` section kind so existing rows keep working.
// Server component — only Carousel itself (auto-rotation, touch state) needs
// "use client"; don't add it back here, it'd opt this whole subtree out of RSC.
export function DualBanner({ p }: { p: DualBannerPayload }) {
  const banners = (p.banners ?? []).filter(b => (b.image_url ?? "").trim());
  if (banners.length === 0) return null;

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-8">
      <Carousel count={banners.length} aspectClass="aspect-[2/1]" ariaLabel="Promotions" hideArrowsOnMobile>
        {banners.map((b, i) => (
          <Link
            key={i}
            href={b.href}
            aria-label={b.alt ?? `Promotional banner ${i + 1}`}
            className="shrink-0 w-full h-full block relative group"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={b.image_url}
              alt={b.alt ?? ""}
              loading={i === 0 ? "eager" : "lazy"}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          </Link>
        ))}
      </Carousel>
    </section>
  );
}
