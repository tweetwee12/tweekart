import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { B2BPromoBannerItem } from "@/features/cms/types";

// Two-up promo strip for the B2B home, mirroring the storefront DualBanner
// layout. Content is CMS-managed (see getB2BPromoBanners); styled with gradients
// so no image assets are needed.
const THEME: Record<string, string> = {
  navy: "bg-gradient-to-br from-navy-800 to-[#0d1a2e]",
  orange: "bg-gradient-to-br from-orange-500 to-orange-600"
};

export function B2BPromoBanner({ banners }: { banners: B2BPromoBannerItem[] }) {
  const items = banners.slice(0, 2);
  if (items.length === 0) return null;

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-8">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {items.map((b, i) => (
          <Link
            key={i}
            href={b.href}
            className={`group relative overflow-hidden rounded-xl p-6 md:p-8 text-white flex flex-col justify-between min-h-[180px] ${
              THEME[b.theme ?? "navy"] ?? THEME.navy
            }`}
          >
            <div className="relative z-[1]">
              {b.eyebrow && (
                <div className="text-[11px] font-bold uppercase tracking-wider text-white/85">{b.eyebrow}</div>
              )}
              <h3 className="font-display font-extrabold text-xl md:text-2xl tracking-tight mt-2 leading-snug">
                {b.title}
              </h3>
              {b.body && <p className="text-white/85 text-[13px] mt-2 max-w-[420px] leading-relaxed">{b.body}</p>}
            </div>
            <span className="relative z-[1] inline-flex items-center gap-1.5 text-[13px] font-bold mt-4 group-hover:gap-2.5 transition-[gap]">
              {b.cta_label ?? "Shop now"} <ArrowRight size={15} strokeWidth={2} />
            </span>
            <div className="pointer-events-none absolute -right-8 -bottom-8 w-40 h-40 rounded-full bg-white/10 blur-2xl" />
          </Link>
        ))}
      </div>
    </section>
  );
}
