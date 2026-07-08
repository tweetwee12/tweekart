import Link from "next/link";
import type { Metadata } from "next";
import { PlayCircle } from "lucide-react";

export const metadata: Metadata = {
  title: "Videos",
  description: "Product videos, hands-on reviews, and buying guides on Tweekart — coming soon.",
  alternates: { canonical: "/videos" }
};

export default function VideosPage() {
  return (
    <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-14 md:py-20">
      <div className="max-w-md mx-auto text-center">
        <span className="inline-flex w-16 h-16 rounded-full bg-orange-50 text-orange-600 items-center justify-center mb-5">
          <PlayCircle size={32} strokeWidth={1.75} />
        </span>
        <h1 className="font-display font-extrabold text-2xl md:text-3xl tracking-tight">Videos are coming soon</h1>
        <p className="text-sm text-ink-500 mt-2 leading-relaxed">
          Product walkthroughs, hands-on reviews, and buying guides will land here shortly. In the meantime, explore the
          full catalog.
        </p>
        <Link
          href="/products"
          className="inline-flex items-center justify-center h-11 px-6 mt-6 rounded-md bg-orange-500 text-white font-semibold text-sm shadow-orange hover:bg-orange-600 transition-colors"
        >
          Browse products
        </Link>
      </div>
    </div>
  );
}
