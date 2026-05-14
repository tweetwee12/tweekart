"use client";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { useWishlist } from "../WishlistContext";

export function WishlistButton({
  productId,
  size = "md",
  variant = "icon"
}: {
  productId: string;
  size?: "sm" | "md";
  variant?: "icon" | "pill";
}) {
  const router = useRouter();
  const { ids, toggle, isAuth } = useWishlist();
  const active = ids.has(productId);

  function handle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!isAuth) {
      router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    void toggle(productId);
  }

  if (variant === "pill") {
    return (
      <button
        type="button"
        onClick={handle}
        aria-pressed={active}
        className={`inline-flex items-center gap-1.5 h-10 px-3.5 rounded-md border text-sm font-bold transition-colors ${
          active
            ? "bg-danger-50 border-danger-100 text-danger-700"
            : "bg-white border-ink-300 text-ink-700 hover:bg-ink-100"
        }`}
      >
        <Heart
          size={16}
          strokeWidth={1.75}
          className={active ? "fill-danger-500 text-danger-500" : ""}
        />
        {active ? "Saved" : "Save for later"}
      </button>
    );
  }

  const dim = size === "sm" ? 14 : 16;
  const box = size === "sm" ? 28 : 32;
  return (
    <button
      type="button"
      onClick={handle}
      aria-label={active ? "Remove from wishlist" : "Add to wishlist"}
      aria-pressed={active}
      style={{ width: box, height: box }}
      className={`rounded-pill bg-white border border-ink-200 flex items-center justify-center transition-colors ${
        active ? "text-danger-500" : "text-ink-500 hover:text-danger-500"
      }`}
    >
      <Heart size={dim} strokeWidth={1.75} className={active ? "fill-danger-500" : ""} />
    </button>
  );
}
