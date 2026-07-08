"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import * as Icons from "lucide-react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { CategoryCardsPayload } from "../types";

type LucideIcon = React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;

// Best-fit lucide icon for each category slug. Takes precedence over the icon
// name stored in the CMS payload so icons stay accurate independent of DB state.
const CATEGORY_ICON_MAP: Record<string, string> = {
  "graphics-card":     "Microchip",
  "printer-scanner":   "Printer",
  "cctv":              "Cctv",
  "cabinet":           "PcCase",
  "monitor":           "Monitor",
  "accessories":       "Package",
  "keyboard-mouse":    "Keyboard",
  "projector":         "Projector",
  "pen":               "Pen",
  "ram":               "MemoryStick",
  "power-supply":      "PlugZap",
  "hdd-ssd":           "HardDrive",
  "motherboard":       "CircuitBoard",
  "speaker-headphone": "Headphones",
};

// CMS payloads still store legacy "/products?category=slug" hrefs. Rewrite them
// to the clean "/category/slug" URL so internal links hit the canonical route
// directly instead of bouncing through the 308 redirect.
function cleanCategoryHref(href: string): string {
  const m = href.match(/^\/products\?category=([^&]+)$/);
  return m ? `/category/${m[1]}` : href;
}

type Card = CategoryCardsPayload["cards"][0];

function CategoryCard({ c }: { c: Card }) {
  const [imgFailed, setImgFailed] = useState(false);
  const iconName = CATEGORY_ICON_MAP[c.slug] ?? c.icon;
  const Icon = ((Icons as unknown) as Record<string, LucideIcon>)[iconName] ?? Icons.Package;

  return (
    <Link
      href={cleanCategoryHref(c.href)}
      className="snap-start shrink-0 w-[72px] md:w-[150px] flex flex-col items-center gap-1.5 md:gap-2 group"
    >
      <div
        className="w-full aspect-[4/5] overflow-hidden bg-orange-50 flex items-center justify-center transition-transform duration-[180ms] group-hover:-translate-y-0.5 group-hover:shadow-md"
        style={{ borderRadius: "9999px 9999px 14px 14px" }}
      >
        {c.image_url && !imgFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={c.image_url}
            alt={c.name}
            className="w-full h-full object-cover"
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <Icon strokeWidth={1.5} className="w-6 h-6 md:w-9 md:h-9 text-orange-600" />
        )}
      </div>
      <span className="text-[11px] md:text-[13px] font-semibold text-center leading-tight text-ink-900">{c.name}</span>
    </Link>
  );
}

export function CategoryCards({ p }: { p: CategoryCardsPayload }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  // Track scroll position so the arrows can disable at either end.
  const sync = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setAtStart(el.scrollLeft <= 1);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [sync]);

  const scrollByPage = (dir: 1 | -1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-8">
      <div className="relative">
        <div
          ref={trackRef}
          onScroll={sync}
          className="flex gap-3 md:gap-4 overflow-x-auto pb-2 snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        >
          {p.cards.map(c => <CategoryCard key={c.slug} c={c} />)}
        </div>

        {/* Arrow controls — desktop only; mobile swipes the track directly. */}
        <button
          type="button"
          onClick={() => scrollByPage(-1)}
          disabled={atStart}
          aria-label="Previous categories"
          className="hidden md:flex absolute left-0 top-[38%] -translate-y-1/2 -translate-x-1/2 w-10 h-10 rounded-pill bg-white border border-ink-200 text-ink-900 items-center justify-center shadow-md transition-all hover:bg-ink-50 disabled:opacity-0 disabled:pointer-events-none"
        >
          <ChevronLeft size={20} strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={() => scrollByPage(1)}
          disabled={atEnd}
          aria-label="Next categories"
          className="hidden md:flex absolute right-0 top-[38%] -translate-y-1/2 translate-x-1/2 w-10 h-10 rounded-pill bg-white border border-ink-200 text-ink-900 items-center justify-center shadow-md transition-all hover:bg-ink-50 disabled:opacity-0 disabled:pointer-events-none"
        >
          <ChevronRight size={20} strokeWidth={2} />
        </button>
      </div>
    </section>
  );
}
