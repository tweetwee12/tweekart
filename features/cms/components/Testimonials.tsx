"use client";
import { useRef } from "react";
import { ChevronLeft, ChevronRight, Star } from "lucide-react";
import type { TestimonialsPayload } from "../types";

export function Testimonials({ p }: { p: TestimonialsPayload }) {
  const ref = useRef<HTMLDivElement>(null);

  function scroll(dir: 1 | -1) {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * (el.clientWidth * 0.85), behavior: "smooth" });
  }

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-12">
      <div className="flex items-end justify-between mb-5">
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600">From buyers</div>
          <h2 className="font-display font-extrabold text-2xl tracking-tight mt-1">{p.title}</h2>
        </div>
        <div className="hidden md:flex gap-2">
          <button
            onClick={() => scroll(-1)}
            className="w-10 h-10 rounded-pill bg-white border border-ink-200 flex items-center justify-center hover:border-ink-300"
            aria-label="Previous"
          >
            <ChevronLeft size={18} strokeWidth={1.75} />
          </button>
          <button
            onClick={() => scroll(1)}
            className="w-10 h-10 rounded-pill bg-white border border-ink-200 flex items-center justify-center hover:border-ink-300"
            aria-label="Next"
          >
            <ChevronRight size={18} strokeWidth={1.75} />
          </button>
        </div>
      </div>
      <div ref={ref} className="flex gap-4 overflow-x-auto snap-x snap-mandatory pb-2 -mx-2 px-2">
        {p.items.map((t, i) => (
          <figure
            key={i}
            className="snap-start shrink-0 w-[320px] md:w-[360px] bg-white border border-ink-200 rounded-lg p-5 shadow-sm"
          >
            {t.rating != null && (
              <div className="flex items-center gap-1 text-warning-500 mb-2.5">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <Star
                    key={idx}
                    size={14}
                    strokeWidth={1.75}
                    className={idx < t.rating! ? "fill-current" : "opacity-30"}
                  />
                ))}
              </div>
            )}
            <blockquote className="text-sm leading-relaxed text-ink-700">&quot;{t.quote}&quot;</blockquote>
            <figcaption className="mt-3.5 text-[13px]">
              <span className="font-bold">{t.author}</span>
              {t.role && <span className="text-ink-500"> · {t.role}</span>}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
