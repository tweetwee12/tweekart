"use client";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import * as Icons from "lucide-react";
import type { BrowseTile, CategoryBrowse } from "../queries";

type LucideIcon = React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;

// Best-fit lucide icon per category slug (mirrors the storefront category cards).
const CATEGORY_ICON_MAP: Record<string, string> = {
  "graphics-card": "Microchip",
  "printer-scanner": "Printer",
  cctv: "Cctv",
  cabinet: "PcCase",
  monitor: "Monitor",
  accessories: "Package",
  "keyboard-mouse": "Keyboard",
  projector: "Projector",
  pen: "Pen",
  ram: "MemoryStick",
  "power-supply": "PlugZap",
  "hdd-ssd": "HardDrive",
  motherboard: "CircuitBoard",
  "speaker-headphone": "Headphones"
};

function iconFor(slug: string): LucideIcon {
  const map = (Icons as unknown) as Record<string, LucideIcon>;
  return map[CATEGORY_ICON_MAP[slug] ?? "Package"] ?? Icons.Package;
}

// Group a category's tiles by brand, preserving order (tiles arrive sorted by
// brand then name), so the right pane reads as brand sections like the mock.
function groupByBrand(tiles: BrowseTile[]): { brand: string; items: BrowseTile[] }[] {
  const out: { brand: string; items: BrowseTile[] }[] = [];
  const idx = new Map<string, number>();
  for (const t of tiles) {
    const key = t.brand || "";
    if (!idx.has(key)) {
      idx.set(key, out.length);
      out.push({ brand: key, items: [] });
    }
    out[idx.get(key)!].items.push(t);
  }
  return out;
}

// Two-pane category explorer (Meesho-style): categories rail on the left, the
// selected category's products as image tiles (grouped by brand) on the right.
export function MobileCategoryBrowser({ data }: { data: CategoryBrowse }) {
  const [active, setActive] = useState(data.categories[0]?.slug ?? "");
  const activeName = data.categories.find(c => c.slug === active)?.name ?? "";
  const groups = groupByBrand(data.byCategory[active] ?? []);

  if (data.categories.length === 0) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 py-12 text-center text-sm text-ink-500">
        No categories are live yet.
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto flex">
      {/* Left rail */}
      <aside className="w-[84px] md:w-[112px] shrink-0 border-r border-ink-100 bg-[var(--bg-page)] sticky top-[60px] self-start max-h-[calc(100dvh-60px)] overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {data.categories.map(c => {
          const on = c.slug === active;
          const Icon = iconFor(c.slug);
          return (
            <button
              key={c.slug}
              type="button"
              onClick={() => setActive(c.slug)}
              aria-pressed={on}
              className={`relative w-full flex flex-col items-center gap-1.5 px-1.5 py-3.5 text-center transition-colors ${
                on ? "bg-white" : "hover:bg-white/60"
              }`}
            >
              {on && <span className="absolute left-0 top-1.5 bottom-1.5 w-1 bg-orange-500 rounded-r-full" />}
              <span
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  on ? "bg-orange-50 text-orange-600" : "bg-white text-ink-500"
                }`}
              >
                <Icon size={22} strokeWidth={1.75} />
              </span>
              <span
                className={`text-[11px] leading-tight font-semibold ${on ? "text-orange-600" : "text-ink-700"}`}
              >
                {c.name}
              </span>
            </button>
          );
        })}
      </aside>

      {/* Right pane */}
      <div className="flex-1 min-w-0 px-3 md:px-5 py-3.5">
        <div className="flex items-center gap-2 mb-3">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-400 whitespace-nowrap">
            {activeName}
          </span>
          <span className="h-px flex-1 bg-ink-100" />
        </div>

        {groups.map((g, gi) => (
          <section key={g.brand || `g${gi}`} className="mb-6">
            {g.brand && <h2 className="font-display font-extrabold text-lg mb-3">{g.brand}</h2>}
            <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-2 gap-y-4">
              {g.items.map(t => (
                <Link key={t.slug} href={`/products/${t.slug}`} className="flex flex-col items-center gap-1.5 group">
                  <span className="relative w-full aspect-square rounded-xl bg-white border border-ink-100 overflow-hidden">
                    {t.image && (
                      <Image
                        src={t.image}
                        alt={t.name}
                        fill
                        sizes="(max-width: 768px) 33vw, 20vw"
                        className="object-contain p-2 group-hover:scale-105 transition-transform duration-[180ms]"
                      />
                    )}
                  </span>
                  <span className="text-[11px] text-center leading-tight line-clamp-2 text-ink-700 group-hover:text-orange-600">
                    {t.name}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
