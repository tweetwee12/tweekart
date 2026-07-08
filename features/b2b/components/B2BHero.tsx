import Link from "next/link";
import { ArrowRight } from "lucide-react";

// Storefront-style hero band for the B2B home. Static (no CMS) — B2B-themed.
export function B2BHero() {
  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-6">
      <div className="relative overflow-hidden rounded-2xl bg-navy-800 text-white px-8 md:px-14 py-12 md:py-16">
        <div className="relative z-[1] max-w-[560px]">
          <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--tk-orange-300)]">
            Tweekart Business
          </p>
          <h1 className="font-display font-extrabold text-3xl md:text-[44px] leading-[1.05] tracking-tight mt-3">
            Wholesale electronics, priced for scale.
          </h1>
          <p className="text-white/70 mt-4 text-[15px] leading-relaxed">
            Tiered pricing, GST invoicing, and bulk ordering across laptops, monitors, peripherals,
            and more. The price drops as your quantity climbs.
          </p>
          <Link
            href="/b2b/products"
            className="inline-flex items-center gap-2 mt-6 h-12 px-6 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600"
          >
            Browse the catalog <ArrowRight size={16} strokeWidth={2} />
          </Link>
        </div>
        <div className="pointer-events-none absolute -right-16 -bottom-16 w-72 h-72 rounded-full bg-orange-500/20 blur-3xl" />
      </div>
    </section>
  );
}
