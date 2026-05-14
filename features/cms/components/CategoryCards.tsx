import Link from "next/link";
import * as Icons from "lucide-react";
import type { CategoryCardsPayload } from "../types";

type LucideIcon = React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;

export function CategoryCards({ p }: { p: CategoryCardsPayload }) {
  return (
    <section className="max-w-[1280px] mx-auto px-6 mt-8">
      <div className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory md:grid md:grid-cols-8 md:overflow-visible">
        {p.cards.map(c => {
          const Icon = ((Icons as unknown) as Record<string, LucideIcon>)[c.icon] ?? Icons.Package;
          return (
            <Link
              key={c.slug}
              href={c.href}
              className="snap-start shrink-0 w-[120px] md:w-auto flex flex-col items-center gap-2.5 py-5 px-2 bg-white border border-ink-100 rounded-lg hover:-translate-y-0.5 hover:shadow-md hover:border-orange-200 transition-all duration-[180ms]"
            >
              <div className="w-12 h-12 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center">
                <Icon size={22} strokeWidth={1.75} />
              </div>
              <span className="text-[13px] font-semibold text-center">{c.name}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
