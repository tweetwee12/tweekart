"use client";
import { useRef, useState } from "react";
import { ProductImage } from "./ProductImage";

export function ProductGallery({ images, alt, isRefurb }: { images: string[]; alt: string; isRefurb: boolean }) {
  const [idx, setIdx] = useState(0);
  const safe = images.length > 0 ? images : [""];
  const trackRef = useRef<HTMLDivElement>(null);

  // Mobile carousel: derive the active slide from the scroll position.
  function onTrackScroll() {
    const el = trackRef.current;
    if (!el) return;
    const next = Math.round(el.scrollLeft / el.clientWidth);
    if (next !== idx) setIdx(next);
  }

  return (
    <>
      {/* Mobile: full-bleed, swipeable carousel with dots — app-style */}
      <div className="md:hidden -mx-4">
        <div className="relative">
          {isRefurb && (
            <span className="absolute z-10 top-3 left-3 bg-orange-50 text-orange-700 text-[10px] font-bold px-2 py-1 rounded-pill">
              CERTIFIED REFURBISHED · 32-POINT CHECK
            </span>
          )}
          <div
            ref={trackRef}
            onScroll={onTrackScroll}
            className="flex overflow-x-auto snap-x snap-mandatory [&::-webkit-scrollbar]:hidden"
            style={{ scrollbarWidth: "none" }}
          >
            {safe.map((src, i) => (
              <div
                key={i}
                className="snap-center shrink-0 grow-0 basis-full aspect-square bg-white flex items-center justify-center"
              >
                {src && <ProductImage src={src} alt={alt} width={420} height={420} className="object-contain" />}
              </div>
            ))}
          </div>
          {safe.length > 1 && (
            <span className="absolute bottom-3 right-3 bg-navy-900/70 text-white text-[11px] font-semibold px-2 py-0.5 rounded-pill tabular-nums">
              {idx + 1}/{safe.length}
            </span>
          )}
        </div>
        {safe.length > 1 && (
          <div className="flex justify-center gap-1.5 mt-3">
            {safe.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-pill transition-all duration-200 ${
                  i === idx ? "w-5 bg-orange-500" : "w-1.5 bg-ink-300"
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Desktop: thumbnail rail + main image */}
      <div className="hidden md:flex gap-3.5">
        <div className="flex flex-col gap-2">
          {safe.slice(0, 5).map((src, i) => (
            <button
              key={i}
              onClick={() => setIdx(i)}
              aria-label={`Show image ${i + 1}`}
              className={`w-16 h-16 rounded-md bg-white flex items-center justify-center transition-colors ${
                idx === i ? "border-2 border-orange-500" : "border border-ink-200"
              }`}
            >
              {src && <ProductImage src={src} alt={alt} width={42} height={42} className="object-contain" />}
            </button>
          ))}
        </div>
        <div className="flex-1 relative aspect-square bg-white border border-ink-200 rounded-xl flex items-center justify-center overflow-hidden">
          {isRefurb && (
            <span className="absolute top-4 left-4 bg-orange-50 text-orange-700 text-[11px] font-bold px-2.5 py-1 rounded-pill">
              CERTIFIED REFURBISHED · 32-POINT CHECK
            </span>
          )}
          <ProductImage src={safe[idx]} alt={alt} width={420} height={420} className="object-contain" />
          {/* PDP image protection — design system rule */}
          <div className="absolute inset-x-0 bottom-0 h-[60px] bg-gradient-to-b from-transparent to-[rgba(14,33,49,0.08)]" />
        </div>
      </div>
    </>
  );
}
