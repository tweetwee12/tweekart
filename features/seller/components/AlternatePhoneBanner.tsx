import Link from "next/link";
import { PhoneCall } from "lucide-react";

/** Shown on every seller page until the alternate phone is set: booking refuses without it (090). */
export function AlternatePhoneBanner() {
  return (
    <div className="print:hidden bg-warning-50 border border-warning-500 px-4 py-3 rounded-md flex gap-3 items-start">
      <PhoneCall size={20} strokeWidth={1.75} className="shrink-0 mt-0.5 text-warning-700" />
      <div>
        <div className="font-bold text-sm text-ink-900">Add an alternate phone number to ship orders</div>
        <p className="text-[13px] mt-1 text-ink-700">
          A second mobile number is now required before any parcel can be booked with the courier.{" "}
          <Link href="/seller/account" className="font-semibold text-orange-600 hover:underline">
            Add it in Account
          </Link>
        </p>
      </div>
    </div>
  );
}
