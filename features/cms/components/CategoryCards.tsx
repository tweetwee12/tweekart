import Link from "next/link";
import * as Icons from "lucide-react";
import type { CategoryCardsPayload } from "../types";

type LucideIcon = React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;

// CMS payloads still store legacy "/products?category=slug" hrefs. Rewrite them
// to the clean "/category/slug" URL so internal links hit the canonical route
// directly instead of bouncing through the 308 redirect.
function cleanCategoryHref(href: string): string {
  const m = href.match(/^\/products\?category=([^&]+)$/);
  return m ? `/category/${m[1]}` : href;
}

export function CategoryCards({ p }: { p: CategoryCardsPayload }) {
  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-8">
      <div className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory md:grid md:grid-cols-8 md:overflow-visible">
        {p.cards.map(c => {
          const Icon = ((Icons as unknown) as Record<string, LucideIcon>)[c.icon] ?? Icons.Package;
          return (
            <Link
              key={c.slug}
              href={cleanCategoryHref(c.href)}
              className="snap-start shrink-0 w-[120px] md:w-auto flex flex-col items-center gap-2 group"
            >
              <div
                className="w-full aspect-[4/5] overflow-hidden bg-orange-50 flex items-center justify-center transition-transform duration-[180ms] group-hover:-translate-y-0.5 group-hover:shadow-md"
                style={{ borderRadius: "9999px 9999px 14px 14px" }}
              >
                {c.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={c.image_url}
                    alt={c.name}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <Icon size={36} strokeWidth={1.5} className="text-orange-600" />
                )}
              </div>
              <span className="text-[13px] font-semibold text-center text-ink-900">{c.name}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
