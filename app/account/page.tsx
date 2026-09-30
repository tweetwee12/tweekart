import Link from "next/link";
import { Package, MapPin, Heart, ArrowRight, LogOut } from "lucide-react";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserId } from "@/features/cart/server";
import { listAddresses } from "@/features/addresses/server";
import { countUserOrders, listUserOrders } from "@/features/orders/server";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AccountOverview() {
  const userId = await getAuthUserId();
  if (!userId) return null;

  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();

  const [addresses, ordersCount, recentOrders, wishlist] = await Promise.all([
    listAddresses(userId),
    countUserOrders(userId),
    listUserOrders(userId, 3),
    sb.from("wishlist_items").select("user_id", { count: "exact", head: true }).eq("user_id", userId)
  ]);

  const defaultAddress = addresses.find(a => a.is_default) ?? addresses[0] ?? null;

  return (
    <div className="space-y-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">
            Hi{user?.email ? `, ${user.email.split("@")[0]}` : ""}
          </h1>
          <p className="text-sm text-ink-600 mt-1">{user?.email}</p>
        </div>
        <form action="/auth/signout" method="post" className="shrink-0">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-md border border-ink-300 bg-white text-sm font-semibold text-ink-700 hover:bg-ink-100 transition-colors"
          >
            <LogOut size={16} strokeWidth={1.75} /> Log out
          </button>
        </form>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Tile href="/account/orders" Icon={Package} label="Orders placed" value={ordersCount.toString()} />
        <Tile href="/account/addresses" Icon={MapPin} label="Saved addresses" value={addresses.length.toString()} />
        <Tile href="/wishlist" Icon={Heart} label="Wishlist items" value={(wishlist.count ?? 0).toString()} />
      </section>

      {defaultAddress && (
        <section className="bg-white border border-ink-200 rounded-xl p-5">
          <header className="flex items-center justify-between">
            <h2 className="font-display font-extrabold text-base">Default delivery address</h2>
            <Link href="/account/addresses" className="text-[13px] font-semibold text-orange-600 hover:text-orange-700">
              Manage →
            </Link>
          </header>
          <div className="mt-3 text-sm leading-relaxed text-ink-700">
            <div className="font-semibold text-ink-900">{defaultAddress.name} <span className="text-[11px] font-bold uppercase tracking-wider text-orange-700 bg-orange-50 px-2 py-0.5 rounded-pill ml-1">{defaultAddress.label}</span></div>
            <div>{defaultAddress.line1}{defaultAddress.line2 ? `, ${defaultAddress.line2}` : ""}</div>
            <div>{defaultAddress.city}, {defaultAddress.state} {defaultAddress.pincode}</div>
            <div className="text-ink-500 mt-1">{defaultAddress.phone}</div>
          </div>
        </section>
      )}

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <header className="flex items-center justify-between">
          <h2 className="font-display font-extrabold text-base">Recent orders</h2>
          <Link href="/account/orders" className="text-[13px] font-semibold text-orange-600 hover:text-orange-700">
            See all →
          </Link>
        </header>
        {recentOrders.length === 0 ? (
          <p className="text-sm text-ink-500 mt-3">You haven&apos;t placed any orders yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-ink-100">
            {recentOrders.map(o => (
              <li key={o.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <Link href={`/account/orders/${o.id}`} className="font-semibold hover:text-orange-600">
                    {o.order_no}
                  </Link>
                  <div className="text-[12px] text-ink-500">
                    {o.items.length} item{o.items.length === 1 ? "" : "s"} ·{" "}
                    {o.placed_at ? new Date(o.placed_at).toLocaleDateString("en-IN") : "draft"}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-semibold tabular-nums">{rupees(o.total)}</div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">{o.status}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-[13px] text-ink-500">
        <Link href="/recommendations" className="font-semibold text-ink-700 hover:underline">
          Recommendation settings
        </Link>
        {" · "}
        Want to leave Tweekart?{" "}
        <Link href="/account/delete" className="font-semibold text-danger-700 hover:underline">
          Delete your account
        </Link>
      </p>
    </div>
  );
}

function Tile({ href, Icon, label, value }: { href: string; Icon: typeof Package; label: string; value: string }) {
  return (
    <Link
      href={href}
      className="bg-white border border-ink-200 rounded-xl p-5 hover:shadow-md hover:border-orange-200 transition-all group"
    >
      <div className="flex items-center justify-between">
        <Icon size={20} strokeWidth={1.75} className="text-orange-600" />
        <ArrowRight size={14} strokeWidth={2} className="text-ink-400 group-hover:text-orange-600 transition-colors" />
      </div>
      <div className="font-display font-extrabold text-3xl tracking-tight mt-3 tabular-nums">{value}</div>
      <div className="text-[12px] font-bold uppercase tracking-wider text-ink-600 mt-1">{label}</div>
    </Link>
  );
}
