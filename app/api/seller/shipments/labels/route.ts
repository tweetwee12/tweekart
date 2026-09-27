import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { listSellerLabelShipments } from "@/features/shipping/booking";
import { EKART_LABELS_MAX, labelPdf } from "@/lib/ekart";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/seller/shipments/labels[?orders=id,id]
//
// Ekart's own courier labels — the ones its rider scans — for many parcels as
// one PDF, so a seller prints the day's run in one go. With `orders`, the ones
// they ticked; without, every parcel booked and waiting for pickup. Orders not
// booked yet have no Ekart label and are left out; if that leaves nothing, the
// seller gets a page saying so rather than a blank PDF.
//
// Opened as a plain link in a new tab, so failures answer as a readable page.
export async function GET(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);

  const raw = new URL(req.url).searchParams.get("orders");
  const orderIds = raw === null ? undefined : raw.split(",").map(s => s.trim()).filter(s => UUID_RE.test(s));
  if (orderIds && orderIds.length === 0) return page("No orders were selected.", 400);

  const shipments = await listSellerLabelShipments(auth.userId, orderIds);
  if (shipments.length === 0) {
    return page(
      orderIds
        ? "None of these orders has been booked with Ekart yet. Press “Ready to ship” on an order to book it, then print its label."
        : "No parcels are waiting for Ekart pickup. Labels appear here once you press “Ready to ship” on an order.",
      404
    );
  }

  const awbs = shipments.map(s => s.awb_code as string).slice(0, EKART_LABELS_MAX);
  const pdf = await labelPdf(awbs);
  if (!pdf.ok) return page(`Ekart could not produce the labels: ${pdf.message}`, 502);

  return new NextResponse(pdf.data, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="ekart-labels-${awbs.length}.pdf"`,
      "Cache-Control": "private, no-store"
    }
  });
}

function page(message: string, status: number) {
  const esc = message.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ekart labels</title><body style="font-family:system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 16px;color:#1c2434"><h1 style="font-size:20px">Ekart labels</h1><p style="font-size:15px;line-height:1.5">${esc}</p><p><a href="/seller/orders" style="color:#e56a00;font-weight:700">Back to orders</a></p></body>`;
  return new NextResponse(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
