import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireSeller } from "@/features/seller/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { documentSupplier, getCreditNote } from "@/features/orders/documents";
import { CreditNoteDocument } from "@/features/orders/components/CreditNoteDocument";

export const dynamic = "force-dynamic";
// Financial document — never index.
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** The seller's copy of one of their credit notes (migration 106). */
export default async function SellerCreditNotePage({ params }: { params: Promise<{ noteId: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const { noteId } = await params;

  const note = await getCreditNote(noteId);
  // Only the seller who issued it: another seller's note is a 404, not a 403,
  // so ids cannot be probed.
  if (!note || note.seller_id !== auth.userId) notFound();

  const [{ data: order }, seller] = await Promise.all([
    supabaseAdmin().from("orders").select("id, order_no, address_snapshot").eq("id", note.order_id).maybeSingle(),
    // The supplier block frozen on the note (its invoice's), not today's seller.
    documentSupplier(auth.userId, note.supplier)
  ]);
  if (!order) notFound();
  const o = order as {
    id: string;
    order_no: string;
    address_snapshot: { name?: string; line1?: string; line2?: string | null; city?: string; state?: string; pincode?: string } | null;
  };
  // A seller sees name + address only, never the customer's phone (same rule
  // as their sales sheet and invoice copy).
  const address = o.address_snapshot
    ? {
        name: o.address_snapshot.name,
        line1: o.address_snapshot.line1,
        line2: o.address_snapshot.line2,
        city: o.address_snapshot.city,
        state: o.address_snapshot.state,
        pincode: o.address_snapshot.pincode
      }
    : null;

  return (
    <CreditNoteDocument
      note={note}
      seller={seller}
      orderNo={o.order_no}
      address={address}
      backHref={`/seller/sales/orders/${o.id}/invoice`}
    />
  );
}
