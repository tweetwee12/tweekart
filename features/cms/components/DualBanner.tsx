import Link from "next/link";
import type { DualBannerPayload } from "../types";

export function DualBanner({ p }: { p: DualBannerPayload }) {
  const banners = p.banners?.slice(0, 2) ?? [];
  if (banners.length === 0) return null;

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-8">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {banners.map((b, i) => (
          <Link
            key={i}
            href={b.href}
            aria-label={b.alt ?? `Promotional banner ${i + 1}`}
            className="block relative overflow-hidden rounded-xl bg-ink-100 aspect-[16/9] group"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={b.image_url}
              alt={b.alt ?? ""}
              loading="lazy"
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          </Link>
        ))}
      </div>
    </section>
  );
}
