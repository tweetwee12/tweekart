import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getAuthUserId } from "@/features/cart/server";
import { getUserOrderDetail } from "@/features/orders/server";
import { ReturnForm } from "./form";
import { variantSummary } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function RequestReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return null;
  const { id } = await params;
  const order = await getUserOrderDetail(userId, id);
  if (!order) notFound();

  // Backend will re-check, but redirecting here gives a clean UX instead of
  // showing a form that will only fail on submit.
  if (order.return_status !== "eligible") {
    redirect(`/account/orders/${id}`);
  }

  const deadline = order.return_deadline_iso
    ? new Date(order.return_deadline_iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
    : null;

  return (
    <div className="space-y-5">
      <Link href={`/account/orders/${id}`} className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-600 hover:text-orange-600">
        <ArrowLeft size={14} strokeWidth={2} /> Back to order
      </Link>

      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Return or replace</h1>
        <p className="text-sm text-ink-600 mt-1">
          Order <span className="font-mono font-bold">{order.order_no}</span>
          {deadline && <> · window closes <b>{deadline}</b></>}
        </p>
      </header>

      <ReturnForm
        orderId={id}
        cod={order.payment_method === "cod"}
        damageOnly={order.return_damage_only}
        items={order.items.map(it => ({
          id: it.id,
          name: it.name,
          image: it.image,
          variant: variantSummary(it.variant_attributes),
          qty: it.qty
        }))}
      />
    </div>
  );
}
