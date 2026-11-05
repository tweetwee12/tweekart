import Link from "next/link";
import { Package, MapPin, Heart, LifeBuoy, Truck, LogOut, UserCog, RotateCcw, Banknote } from "lucide-react";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getAuthUserId } from "@/features/cart/server";
import { listAddresses } from "@/features/addresses/server";
import { listUserOrders } from "@/features/orders/server";
import { countOpenTickets } from "@/features/support/server";
import { displayNameOf } from "@/lib/display-name";
import { statusLabel } from "@/lib/shipment-tracking";
import { istDate, rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

const ACTIVE = new Set(["placed", "confirmed", "packed", "shipped"]);

/**
 * Account overview, in the order a customer arrives with a question: what is
 * on its way, what is still being sorted out (returns, refunds, support
 * cases), then shortcuts, then everything else.
 */
export default async function AccountOverview() {
  const userId = await getAuthUserId();
  if (!userId) return null;

  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const admin = supabaseAdmin();

  const [addresses, orders, openTickets, { data: openReturns }, { data: pendingRefunds }] = await Promise.all([
    listAddresses(userId),
    listUserOrders(userId, 20),
    countOpenTickets(userId),
    admin
      .from("returns")
      .select("id, order_id, status")
      .eq("user_id", userId)
      .in("status", ["requested", "approved", "received"]),
    // Refunds are keyed by order; this customer's orders bound the query.
    admin
      .from("refunds")
      .select("id, order_id, amount, status")
      .eq("user_id", userId)
      .in("status", ["initiated", "failed", "awaiting_details"])
  ]);

  const active = orders.filter(o => ACTIVE.has(o.status));
  const returns = (openReturns ?? []) as Array<{ id: string; order_id: string; status: string }>;
  const refunds = (pendingRefunds ?? []) as Array<{ id: string; order_id: string; amount: number; status: string }>;
  const orderNo = new Map(orders.map(o => [o.id, o.order_no]));
  const name = displayNameOf(user, "there");

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Hi, {name}</h1>
          <p className="text-sm text-ink-600 mt-1">
            {user?.email}
            {" · "}
            <Link href="/account/profile" className="font-semibold text-orange-600 hover:text-orange-700">Profile & security</Link>
          </p>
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

      {/* 1. On its way */}
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <header className="flex items-center justify-between">
          <h2 className="font-display font-extrabold text-base">On its way</h2>
          <Link href="/account/orders" className="text-[13px] font-semibold text-orange-600 hover:text-orange-700">All orders →</Link>
        </header>
        {active.length === 0 ? (
          <p className="text-sm text-ink-500 mt-3">
            Nothing on its way right now.{" "}
            <Link href="/" className="font-semibold text-orange-600 hover:text-orange-700">Continue shopping</Link>
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-ink-100">
            {active.map(o => (
              <li key={o.id} className="py-3 flex items-center gap-3">
                {o.items[0]?.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={o.items[0].image} alt="" className="w-12 h-12 rounded-lg object-cover bg-ink-100 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <Link href={`/account/orders/${o.id}`} className="font-semibold hover:text-orange-600">{o.order_no}</Link>
                  <div className="text-[12px] text-ink-500 truncate">
                    {/* Courier statuses arrive in any case ("OUT FOR DELIVERY"); same wording as the orders list. */}
                    {statusLabel(o.latest_tracking ?? o.status)}
                    {o.estimated_delivery_at
                      ? ` · arriving by ${istDate(o.estimated_delivery_at, { day: "numeric", month: "short" })}`
                      : ""}
                  </div>
                </div>
                <Link
                  href={`/account/orders/${o.id}#tracking`}
                  className="shrink-0 h-9 px-3 inline-flex items-center gap-1 rounded-md border border-ink-300 text-[13px] font-bold text-ink-700 hover:bg-ink-100"
                >
                  <Truck size={14} /> Track
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 2. Being sorted out */}
      {(returns.length > 0 || refunds.length > 0 || openTickets > 0) && (
        <section className="bg-white border border-ink-200 rounded-xl p-5">
          <h2 className="font-display font-extrabold text-base">In progress</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {returns.map(r => (
              <li key={r.id} className="flex items-center gap-2">
                <RotateCcw size={15} className="text-ink-500" />
                <Link href={`/account/orders/${r.order_id}`} className="hover:text-orange-600">
                  Return for {orderNo.get(r.order_id) ?? "an order"} —{" "}
                  {r.status === "requested" ? "under review" : r.status === "approved" ? "approved, pickup next" : "item received, refund next"}
                </Link>
              </li>
            ))}
            {refunds.map(r => (
              <li key={r.id} className="flex items-center gap-2">
                <Banknote size={15} className="text-ink-500" />
                <Link href={`/account/orders/${r.order_id}`} className="hover:text-orange-600">
                  Refund of {rupees(r.amount)}{orderNo.get(r.order_id) ? ` for ${orderNo.get(r.order_id)}` : ""} —{" "}
                  {r.status === "failed" ? "being retried" : r.status === "awaiting_details" ? "waiting for your details" : "on its way"}
                </Link>
              </li>
            ))}
            {openTickets > 0 && (
              <li className="flex items-center gap-2">
                <LifeBuoy size={15} className="text-ink-500" />
                <Link href="/account/support" className="hover:text-orange-600">
                  {openTickets} open support request{openTickets === 1 ? "" : "s"}
                </Link>
              </li>
            )}
          </ul>
        </section>
      )}

      {/* 3. Shortcuts — large, labelled, thumb-sized on a phone */}
      <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Shortcut href="/account/orders" Icon={Package} label="My orders" />
        <Shortcut href="/track-order" Icon={Truck} label="Track order" />
        <Shortcut href="/wishlist" Icon={Heart} label="Wishlist" />
        <Shortcut href="/account/addresses" Icon={MapPin} label={`Addresses (${addresses.length})`} />
        <Shortcut href="/account/support" Icon={LifeBuoy} label="Help & support" />
      </section>

      <p className="text-[13px] text-ink-500">
        <Link href="/account/profile" className="font-semibold text-ink-700 hover:underline">
          <UserCog size={13} className="inline -mt-0.5 mr-1" />
          Profile & security
        </Link>
        {" · "}
        <Link href="/recommendations" className="font-semibold text-ink-700 hover:underline">Recommendation settings</Link>
        {" · "}
        Want to leave Tweekart?{" "}
        <Link href="/account/delete" className="font-semibold text-danger-700 hover:underline">Delete your account</Link>
      </p>
    </div>
  );
}

function Shortcut({ href, Icon, label }: { href: string; Icon: typeof Package; label: string }) {
  return (
    <Link
      href={href}
      className="bg-white border border-ink-200 rounded-xl p-4 min-h-[88px] flex flex-col justify-between hover:shadow-md hover:border-orange-200 transition-all"
    >
      <Icon size={22} strokeWidth={1.75} className="text-orange-600" />
      <span className="text-sm font-bold text-ink-800 mt-2">{label}</span>
    </Link>
  );
}
