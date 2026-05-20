import type { Metadata } from "next";
import Link from "next/link";
import { Rss } from "lucide-react";
import { StaticPage } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "Blog",
  description: "Buying guides, refurbishment explainers, and Tweekart news."
};

export default function BlogPage() {
  return (
    <StaticPage
      eyebrow="Company"
      title="The Tweekart blog"
      intro="Buying guides, refurbishment explainers, and platform news — coming soon."
    >
      <div className="rounded-md border border-ink-200 bg-white p-10 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-pill bg-orange-50 text-orange-600">
          <Rss size={26} strokeWidth={1.75} />
        </div>
        <h2 className="font-display text-lg font-bold text-ink-900">No posts yet</h2>
        <p className="mx-auto mt-2 max-w-[420px] text-[14px] leading-relaxed text-ink-600">
          We&apos;re putting together honest guides on buying refurbished electronics, what our
          certification really checks, and how to get the best value. Check back shortly.
        </p>
        <Link
          href="/products"
          className="mt-6 inline-block h-11 rounded-md bg-orange-500 px-5 font-semibold leading-[2.6] text-white shadow-orange hover:bg-orange-600"
        >
          Browse products
        </Link>
      </div>
    </StaticPage>
  );
}
