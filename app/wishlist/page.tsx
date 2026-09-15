import { redirect } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { Heart } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { StorefrontFooter } from "@/components/StorefrontFooter";
import { CartProvider } from "@/features/cart/CartProvider";
import { WishlistProvider } from "@/features/wishlist/WishlistContext";
import { WishlistButton } from "@/features/wishlist/components/WishlistButton";
import { getAuthUserId } from "@/features/cart/server";
import { listWishlistProducts } from "@/features/wishlist/server";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function WishlistPage() {
  const userId = await getAuthUserId();
  if (!userId) redirect("/login?next=/wishlist");
  const items = await listWishlistProducts(userId);

  return (
    <CartProvider isAuth={true}>
      <WishlistProvider isAuth={true}>
        <TopNav />
        <main className="min-h-[calc(100vh-200px)] bg-[var(--bg-page)]">
          <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-8">
            <h1 className="font-display font-extrabold text-3xl tracking-tight">Saved for later</h1>
            <p className="text-sm text-ink-600 mt-1">
              {items.length === 0
                ? "Nothing saved yet — tap the heart on any product to add it here."
                : `${items.length} item${items.length === 1 ? "" : "s"}`}
            </p>

            {items.length === 0 ? (
              <div className="bg-white border border-ink-200 rounded-xl p-12 text-center mt-6">
                <Heart size={32} strokeWidth={1.5} className="text-ink-300 mx-auto" />
                <p className="mt-3 font-display font-bold">Your wishlist is empty.</p>
                <Link
                  href="/products"
                  className="inline-block mt-3 h-10 px-4 leading-[2.4] rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600"
                >
                  Browse products
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 mt-6">
                {items.map(p => (
                  <article
                    key={p.id}
                    className={`bg-white border border-ink-200 rounded-lg overflow-hidden flex flex-col ${
                      p.available ? "" : "opacity-70"
                    }`}
                  >
                    <Link href={`/products/${p.slug}`} className="relative aspect-[1/0.85] bg-[var(--bg-page)] flex items-center justify-center">
                      {p.images[0] && (
                        <Image src={p.images[0]} alt={p.name} width={180} height={140} className="object-contain w-auto h-[60%]" />
                      )}
                      <div className="absolute top-2.5 right-2.5">
                        <WishlistButton productId={p.id} size="sm" />
                      </div>
                    </Link>
                    <div className="p-3 flex flex-col gap-1">
                      <span className="text-[11px] text-ink-500 font-semibold uppercase tracking-wider">{p.brand}</span>
                      <Link href={`/products/${p.slug}`} className="font-display font-bold text-sm line-clamp-2 min-h-[36px] hover:text-orange-600">
                        {p.name}
                      </Link>
                      <div
                        className="font-display font-extrabold text-success-600"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {rupees(p.price)}
                      </div>
                      {!p.available && (
                        <p className="text-[11px] text-danger-700 font-semibold">No longer available</p>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </main>
        <StorefrontFooter />
      </WishlistProvider>
    </CartProvider>
  );
}
