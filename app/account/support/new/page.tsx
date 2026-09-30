import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getAuthUserId } from "@/features/cart/server";
import { listUserOrders } from "@/features/orders/server";
import { NewTicketForm } from "@/features/support/components/NewTicketForm";
import { TICKET_TOPICS } from "@/features/support/topics";

export const dynamic = "force-dynamic";

export default async function NewSupportRequestPage({
  searchParams
}: {
  searchParams: Promise<{ order?: string; topic?: string }>;
}) {
  const userId = await getAuthUserId();
  if (!userId) return null;
  const sp = await searchParams;
  const orders = await listUserOrders(userId, 30);
  // Only pre-select an order that is the customer's own.
  const initialOrderId = sp.order && orders.some(o => o.id === sp.order) ? sp.order : null;
  const initialTopic = sp.topic && TICKET_TOPICS.some(t => t.id === sp.topic) ? sp.topic : null;

  return (
    <div className="space-y-5">
      <Link href="/account/support" className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-600 hover:text-orange-600">
        <ArrowLeft size={14} strokeWidth={2} /> Help & support
      </Link>
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Get help</h1>
      <NewTicketForm
        orders={orders.map(o => ({ id: o.id, order_no: o.order_no }))}
        initialOrderId={initialOrderId}
        initialTopic={initialTopic}
      />
    </div>
  );
}
