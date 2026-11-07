import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getAuthUserId } from "@/features/cart/server";
import { requireAdmin } from "@/features/admin/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getUserOrderDetail } from "@/features/orders/server";
import { getCreditNote, getSellerIdentities } from "@/features/orders/documents";
import { CreditNoteDocument } from "@/features/orders/components/CreditNoteDocument";

export const dynamic = "force-dynamic";
// Personal financial document — never index.
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** The customer's copy of a credit note on one of their orders (migration 106). */
export default async function CustomerCreditNotePage({ params }: { params: Promise<{ id: string; noteId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) redirect("/login?next=/account/orders");
  const { id, noteId } = await params;
  let order = await getUserOrderDetail(userId, id);
  // Admins open it from the order too — the role is checked here, and the order
  // is read as its owner's, never on an id from the request alone.
  if (!order && (await requireAdmin()).ok) {
    const { data } = await supabaseAdmin().from("orders").select("user_id").eq("id", id).maybeSingle();
    if (data?.user_id) order = await getUserOrderDetail(data.user_id as string, id);
  }
  if (!order) notFound();

  const note = await getCreditNote(noteId);
  // The note must be on THIS order: the order is what proved it is theirs.
  if (!note || note.order_id !== order.id) notFound();
  const seller = (await getSellerIdentities([note.seller_id])).get(note.seller_id) ?? null;

  return (
    <main>
      <CreditNoteDocument
      note={note}
      seller={seller}
      orderNo={order.order_no}
      address={order.address_snapshot}
        backHref={`/orders/${order.id}/invoice`}
      />
    </main>
  );
}
