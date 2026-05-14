"use client";
import { useState } from "react";
import { ProductImage } from "./ProductImage";

export function ProductGallery({ images, alt, isRefurb }: { images: string[]; alt: string; isRefurb: boolean }) {
  const [idx, setIdx] = useState(0);
  const safe = images.length > 0 ? images : [""];

  return (
    <div className="flex gap-3.5">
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
  );
}
