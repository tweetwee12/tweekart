"use client";
import { useState } from "react";
import Link from "next/link";
import * as Icons from "lucide-react";
import { subCategoryHref, type MainCategory } from "@/features/categories/taxonomy";

type LucideIcon = React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;

function iconFor(name: string): LucideIcon {
  const map = (Icons as unknown) as Record<string, LucideIcon>;
  return map[name] ?? Icons.Package;
}

// Two-pane category explorer (Meesho-style): main categories rail on the left,
// the selected main's SUB-categories as icon/image tiles on the right.
export function MobileCategoryBrowser({ mains }: { mains: MainCategory[] }) {
  const [active, setActive] = useState(mains[0]?.slug ?? "");
  const current = mains.find(m => m.slug === active) ?? mains[0];

  if (!mains.length) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 py-12 text-center text-sm text-ink-500">
        No categories are configured yet.
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto flex">
      {/* Left rail — main categories */}
      <aside className="w-[92px] md:w-[120px] shrink-0 border-r border-ink-100 bg-[var(--bg-page)] sticky top-[60px] self-start max-h-[calc(100dvh-60px)] overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {mains.map(m => {
          const on = m.slug === active;
          const Icon = iconFor(m.icon);
          return (
            <button
              key={m.slug}
              type="button"
              onClick={() => setActive(m.slug)}
              aria-pressed={on}
              className={`relative w-full flex flex-col items-center gap-1.5 px-1.5 py-3.5 text-center transition-colors ${
                on ? "bg-white" : "hover:bg-white/60"
              }`}
            >
              {on && <span className="absolute left-0 top-1.5 bottom-1.5 w-1 bg-orange-500 rounded-r-full" />}
              <span
                className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center transition-colors ${
                  on ? "bg-orange-50 text-orange-600" : "bg-white text-ink-500"
                }`}
              >
                {m.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.image_url} alt={m.name} className="w-full h-full object-cover" loading="lazy" />
                ) : (
                  <Icon size={22} strokeWidth={1.75} />
                )}
              </span>
              <span className={`text-[11px] leading-tight font-semibold ${on ? "text-orange-600" : "text-ink-700"}`}>
                {m.name}
              </span>
            </button>
          );
        })}
      </aside>

      {/* Right pane — sub-categories of the selected main */}
      <div className="flex-1 min-w-0 px-3 md:px-5 py-3.5">
        <div className="flex items-center gap-2 mb-4">
          <h1 className="font-display font-extrabold text-lg md:text-xl">{current?.name}</h1>
          <span className="h-px flex-1 bg-ink-100" />
        </div>

        {current && current.subs.length > 0 ? (
          <div className="grid grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-x-2 gap-y-5">
            {current.subs.map(s => {
              const Icon = iconFor(s.icon);
              return (
                <Link
                  key={s.slug}
                  href={subCategoryHref(s.slug)}
                  className="flex flex-col items-center gap-1.5 group"
                >
                  <span className="relative w-full aspect-square rounded-full overflow-hidden bg-orange-50 flex items-center justify-center group-hover:-translate-y-0.5 group-hover:shadow-md transition-[transform,box-shadow] duration-[180ms]">
                    {s.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={s.image_url}
                        alt={s.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <Icon className="w-7 h-7 md:w-8 md:h-8 text-orange-600" strokeWidth={1.5} />
                    )}
                  </span>
                  <span className="text-[11px] md:text-[12px] text-center leading-tight text-ink-800 group-hover:text-orange-600">
                    {s.name}
                  </span>
                </Link>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-ink-500">No sub-categories yet.</p>
        )}
      </div>
    </div>
  );
}
