import Link from "next/link";
import { AlertTriangle, CalendarClock, CircleAlert } from "lucide-react";
import type { SellerAlert } from "@/features/seller/gstAlerts";

/**
 * The seller's GST alerts (features/seller/gstAlerts.ts). Renders nothing when
 * there are none, so a seller with nothing to do sees no extra card.
 */
export function SellerGstAlerts({ alerts }: { alerts: SellerAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5" aria-labelledby="gst-alerts-title">
      <h2 id="gst-alerts-title" className="font-display font-extrabold text-base text-ink-900">
        GST alerts
      </h2>
      <ul className="mt-3 divide-y divide-ink-100">
        {alerts.map(a => {
          const Icon = a.level === "danger" ? AlertTriangle : a.level === "warning" ? CircleAlert : CalendarClock;
          const color = a.level === "danger" ? "text-danger-700" : a.level === "warning" ? "text-warning-700" : "text-ink-500";
          return (
            <li key={a.id} className="py-2.5 flex gap-3">
              <Icon size={17} strokeWidth={2} className={`shrink-0 mt-0.5 ${color}`} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-bold text-ink-900">{a.title}</div>
                <div className="text-[12px] text-ink-600 mt-0.5">{a.detail}</div>
              </div>
              {a.href && (
                <Link href={a.href} className="shrink-0 self-center text-[12px] font-bold text-orange-600 hover:underline">
                  {a.action ?? "Open"}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
