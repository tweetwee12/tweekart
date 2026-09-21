import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { requireSeller } from "@/features/seller/auth";
import { getShipment } from "@/features/shipping/booking";
import { labelPdf } from "@/lib/ekart";

// GET /api/shipments/[id]/label — the Ekart courier label for one booking, as a
// PDF. Fetched from Ekart on each request rather than stored: it is small, and
// Ekart stays the single source of the barcode the courier scans.
//
// Who may open it: an admin, or the seller whose parcel it is.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const shipment = await getShipment(id);
  if (!shipment || !shipment.awb_code || shipment.provider !== "ekart" || shipment.status === "cancelled") {
    return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  }

  const admin = await requireAdmin();
  if (!admin.ok) {
    const seller = await requireSeller();
    if (!seller.ok || seller.userId !== shipment.seller_id) {
      return NextResponse.json({ ok: false }, { status: 403 });
    }
  }

  const pdf = await labelPdf(shipment.awb_code);
  if (!pdf.ok) return NextResponse.json({ ok: false, reason: pdf.reason, message: pdf.message }, { status: 502 });
  return new NextResponse(pdf.data, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="label-${shipment.channel_order_id}.pdf"`,
      "Cache-Control": "private, no-store"
    }
  });
}
