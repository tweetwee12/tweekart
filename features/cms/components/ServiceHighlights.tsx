import * as Icons from "lucide-react";
import type { ServiceHighlightsPayload } from "../types";

type LucideIcon = React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;

export function ServiceHighlights({ p }: { p: ServiceHighlightsPayload }) {
  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-12">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-orange-50 p-6 rounded-xl">
        {p.items.map((it, i) => {
          const Icon = ((Icons as unknown) as Record<string, LucideIcon>)[it.icon] ?? Icons.Truck;
          return (
            <div key={i} className="flex gap-3.5 items-start">
              <div className="w-10 h-10 rounded-md bg-white text-orange-600 flex items-center justify-center shrink-0">
                <Icon size={20} strokeWidth={1.75} />
              </div>
              <div>
                <div className="font-bold text-sm">{it.title}</div>
                <div className="text-xs text-ink-600 mt-0.5">{it.subtitle}</div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
