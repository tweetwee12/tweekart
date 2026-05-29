import Link from "next/link";
import Image from "next/image";
import type { BrandSpotlightPayload } from "../types";

export function BrandSpotlight({ p }: { p: BrandSpotlightPayload }) {
  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-12">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600">Brand spotlight</div>
      <h2 className="font-display font-extrabold text-2xl tracking-tight mt-1 mb-5">{p.title}</h2>
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3">
        {p.brands.map(b => (
          <Link
            key={b.name}
            href={b.href}
            className="bg-white border border-ink-200 rounded-lg h-24 flex items-center justify-center grayscale hover:grayscale-0 hover:shadow-sm hover:border-ink-300 transition-all"
            aria-label={b.name}
          >
            <Image src={b.logo_url} alt={b.name} width={96} height={36} className="object-contain max-h-9 w-auto" />
          </Link>
        ))}
      </div>
    </section>
  );
}
