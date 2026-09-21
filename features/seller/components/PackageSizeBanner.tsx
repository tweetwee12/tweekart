import Link from "next/link";
import { PackageX } from "lucide-react";
import { FLAT_DELIVERY_FEE } from "@/lib/pricing";
import { rupees } from "@/lib/format";

/**
 * Tells a seller how many of their listings have no package size, and what
 * that costs them: delivery can only be charged at the flat fee, and Ekart
 * cannot be booked, so the order cannot move past "accepted" until they add it.
 * Renders nothing once every listing has one.
 */
export function PackageSizeBanner({ count, showLink = true }: { count: number; showLink?: boolean }) {
  if (count <= 0) return null;
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-xl border border-warning-500 bg-warning-50 px-4 py-3.5">
      <PackageX size={20} strokeWidth={1.75} className="text-warning-700 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-[220px] text-[13px] text-ink-700 leading-snug">
        <p className="font-bold text-ink-900">
          {count} {count === 1 ? "product has" : "products have"} no package size
        </p>
        <p className="mt-0.5">
          Every product needs its packed box size and weight. Until you add it, customers are charged a flat{" "}
          {rupees(FLAT_DELIVERY_FEE)} for delivery instead of the real courier rate, and you can&apos;t press
          &ldquo;Ready to ship&rdquo; to book the Ekart pickup for its orders.
        </p>
      </div>
      {showLink && (
        <Link
          href="/seller/products/package"
          className="h-10 px-4 inline-flex items-center rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600 shrink-0"
        >
          Add package sizes
        </Link>
      )}
    </div>
  );
}
