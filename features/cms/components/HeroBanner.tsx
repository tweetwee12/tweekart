import Link from "next/link";
import { ArrowRight, BadgeCheck } from "lucide-react";
import type { HeroPayload } from "../types";
import { HeroCarousel } from "./HeroCarousel";

export function HeroBanner({ p }: { p: HeroPayload }) {
  if (p.slides && p.slides.length > 0) {
    return <HeroCarousel slides={p.slides} />;
  }
  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-6">
      <div className="relative rounded-xl overflow-hidden bg-gradient-to-br from-navy-800 via-navy-700 to-navy-600 p-8 sm:p-12 md:p-16 grid md:grid-cols-[1.2fr_1fr] items-center gap-6 min-h-[280px] md:min-h-[320px]">
        <div>
          {p.eyebrow && (
            <div className="inline-flex items-center gap-2 bg-orange-500/15 text-orange-300 text-xs font-bold px-3 py-1.5 rounded-pill tracking-wider mb-4">
              <BadgeCheck size={14} strokeWidth={1.75} />
              {p.eyebrow}
            </div>
          )}
          <h1 className="font-display font-extrabold text-white text-4xl md:text-5xl leading-[1.05] tracking-tight">
            {p.title}
            {p.title_accent && (
              <>
                <br />
                <span className="text-orange-400">{p.title_accent}</span>
              </>
            )}
          </h1>
          {p.subtitle && (
            <p className="text-white/75 text-base leading-relaxed mt-3.5 max-w-md">{p.subtitle}</p>
          )}
          <div className="flex flex-wrap gap-3 mt-7">
            <Link
              href={p.cta_href ?? "#"}
              className="inline-flex items-center gap-2 bg-orange-500 text-white px-6 h-13 rounded-md font-semibold text-[15px] shadow-orange hover:bg-orange-600 transition-colors"
            >
              {p.cta_label}
              <ArrowRight size={16} strokeWidth={1.75} />
            </Link>
            {p.secondary_label && p.secondary_href && (
              <Link
                href={p.secondary_href}
                className="inline-flex items-center px-6 h-13 rounded-md font-semibold text-[15px] bg-transparent text-white border border-white/30 hover:bg-white/10 transition-colors"
              >
                {p.secondary_label}
              </Link>
            )}
          </div>
        </div>
        <div className="hidden md:flex justify-center items-center">
          {p.media_kind === "video" ? (
            <video
              src={p.media_url}
              poster={p.poster_url}
              autoPlay
              muted
              loop
              playsInline
              className="w-[340px] h-[240px] object-cover rounded-xl border border-white/10"
            />
          ) : (
            // Plain <img> — hero comes from external R2 and we don't want next/image
            // forcing a remote-loader round-trip on the LCP element.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={p.media_url}
              alt=""
              className="w-[340px] h-[240px] object-cover rounded-xl border border-white/10"
            />
          )}
        </div>
      </div>
    </section>
  );
}
