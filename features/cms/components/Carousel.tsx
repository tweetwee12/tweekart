"use client";

import { useEffect, useRef, useState, useCallback, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const AUTOPLAY_MS = 5000;
// Min horizontal thumb travel (px) to count as a swipe rather than a tap.
const SWIPE_THRESHOLD = 40;

// Generic auto-rotating banner track: index state, autoplay (pauses on hover),
// arrows, and dots. Content-agnostic — the caller passes `count` slide nodes as
// children (each must be `shrink-0 w-full`), and picks the aspect ratio. Shared
// by the hero slider and the homepage promo-banner slider.
export function Carousel({
  count,
  aspectClass,
  ariaLabel = "Promotional banners",
  hideArrowsOnMobile = false,
  children
}: {
  count: number;
  aspectClass: string;
  ariaLabel?: string;
  // Hide the prev/next arrows on phones (dots + autoplay still navigate). Used
  // by the promo-banner slider; the hero keeps its arrows at every breakpoint.
  hideArrowsOnMobile?: boolean;
  children: ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  // Horizontal thumb-swipe: remember where the finger landed, then on lift move
  // a slide if it travelled far enough. Vertical scroll is left untouched (we
  // never preventDefault on move), so the page still scrolls through the banner.
  const touchStartX = useRef<number | null>(null);
  const swiped = useRef(false);

  const go = useCallback(
    (next: number) => setIndex(((next % count) + count) % count),
    [count]
  );

  function onTouchStart(e: React.TouchEvent) {
    touchStartX.current = e.touches[0].clientX;
    swiped.current = false;
    setPaused(true);
  }
  function onTouchEnd(e: React.TouchEvent) {
    const start = touchStartX.current;
    touchStartX.current = null;
    setPaused(false);
    if (start === null || count < 2) return;
    const dx = e.changedTouches[0].clientX - start;
    if (Math.abs(dx) < SWIPE_THRESHOLD) return;
    swiped.current = true;
    go(dx < 0 ? index + 1 : index - 1); // swipe left → next, right → prev
  }
  // Swallow the click that a browser fires after a swipe, so a swipe doesn't
  // also open the banner's link.
  function onClickCapture(e: React.MouseEvent) {
    if (swiped.current) {
      e.preventDefault();
      e.stopPropagation();
      swiped.current = false;
    }
  }

  useEffect(() => {
    if (paused || count < 2) return;
    const id = setInterval(() => setIndex(i => (i + 1) % count), AUTOPLAY_MS);
    return () => clearInterval(id);
  }, [paused, count]);

  // Keep the index in range if the slide count changes (e.g. mobile has fewer).
  useEffect(() => {
    setIndex(i => (i >= count ? 0 : i));
  }, [count]);

  if (count === 0) return null;

  return (
    <div
      className={`relative rounded-xl overflow-hidden bg-ink-100 touch-pan-y select-none ${aspectClass}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onClickCapture={onClickCapture}
      role="region"
      aria-label={ariaLabel}
    >
      <div
        className="absolute inset-0 flex transition-transform duration-500 ease-out"
        style={{ transform: `translateX(-${index * 100}%)` }}
      >
        {children}
      </div>

      {count > 1 && (
        <>
          <button
            type="button"
            onClick={() => go(index - 1)}
            aria-label="Previous banner"
            className={`absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-pill bg-white/90 hover:bg-white text-ink-900 items-center justify-center shadow-md transition-colors ${
              hideArrowsOnMobile ? "hidden md:flex" : "flex"
            }`}
          >
            <ChevronLeft size={20} strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => go(index + 1)}
            aria-label="Next banner"
            className={`absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-pill bg-white/90 hover:bg-white text-ink-900 items-center justify-center shadow-md transition-colors ${
              hideArrowsOnMobile ? "hidden md:flex" : "flex"
            }`}
          >
            <ChevronRight size={20} strokeWidth={2} />
          </button>

          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2">
            {Array.from({ length: count }).map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => go(i)}
                aria-label={`Go to banner ${i + 1}`}
                className={`h-2 rounded-pill transition-all ${
                  i === index ? "w-6 bg-orange-500" : "w-2 bg-white/70 hover:bg-white"
                }`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
