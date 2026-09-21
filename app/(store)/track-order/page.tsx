import type { Metadata } from "next";
import { TrackOrderForm } from "@/features/orders/components/TrackOrderForm";

export const metadata: Metadata = {
  title: "Track your order",
  description: "Track a Tweekart order with its order number and phone number — no sign-in needed."
};

// Tracking for anyone with the order number and the delivery phone — see
// features/orders/track.ts. `?order=TK-1234-5678` pre-fills the number.
export default async function TrackOrderPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
      <div className="max-w-[760px] mx-auto px-4 md:px-6 pt-6 md:pt-10 pb-12">
        <div className="text-[12px] font-bold uppercase tracking-wider text-orange-600">Help</div>
        <h1 className="font-display font-extrabold text-3xl tracking-tight mt-1">Track your order</h1>
        <p className="text-sm text-ink-600 mt-2 mb-6">
          Enter your order number and the phone number it is being delivered to. No sign-in needed.
        </p>
        <TrackOrderForm initialOrderNo={typeof sp.order === "string" ? sp.order.slice(0, 20) : ""} />
      </div>
    </div>
  );
}
