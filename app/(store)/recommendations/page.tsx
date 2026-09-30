import type { Metadata } from "next";
import Link from "next/link";
import { RecommendationSettings } from "@/features/account/components/RecommendationSettings";

// Static page (no cookies); the settings card talks to the API from the browser.

export const metadata: Metadata = {
  title: "Why these products? | Tweekart",
  description: "How Tweekart picks the products on your home page, and how to turn it off."
};

export default function RecommendationsPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-10 text-ink-700 leading-relaxed">
      <h1 className="font-display font-extrabold text-3xl tracking-tight text-ink-900">Why these products?</h1>
      <p className="mt-2">
        The products on your home page are ordered for you, so things you are likely to want come first. Nothing is hidden
        from you — every product is still there as you scroll.
      </p>

      <div className="mt-6">
        <RecommendationSettings />
      </div>

      <h2 className="font-display font-extrabold text-lg text-ink-900 mt-8">What we use</h2>
      <ul className="list-disc pl-5 mt-2 space-y-1">
        <li>Products you recently looked at, added to your cart or saved to your wishlist</li>
        <li>What you searched for on Tweekart</li>
        <li>What you bought before — so we show related items, not the same one again</li>
        <li>The categories and price range you usually shop in</li>
        <li>What is popular and new on Tweekart right now</li>
      </ul>

      <h2 className="font-display font-extrabold text-lg text-ink-900 mt-6">What we don&apos;t do</h2>
      <ul className="list-disc pl-5 mt-2 space-y-1">
        <li>We don&apos;t sell or share this with anyone, and don&apos;t use it for ads on other sites.</li>
        <li>We don&apos;t guess anything personal about you — only product categories and prices.</li>
        <li>
          If you are not signed in, the activity used to pick your products stays on this device. It is sent only to
          pick your products at that moment, and is not saved on our servers. (We still count page visits without your
          name attached, to know what is popular.)
        </li>
      </ul>

      <p className="mt-6 text-[13px] text-ink-600">
        When recommendations are off, the home page shows products in our standard order. If your browser sends a Global
        Privacy Control signal, they start off until you turn them on. New here? You&apos;ll see a mix of popular products and
        new arrivals. With a delivery PIN code saved, products that can&apos;t be delivered there are left out.
      </p>

      <p className="mt-6 text-sm">
        See also our{" "}
        <Link href="/privacy" className="font-semibold text-orange-600 hover:underline">
          privacy policy
        </Link>
        .
      </p>
    </div>
  );
}
