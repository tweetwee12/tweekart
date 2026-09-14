import { ShieldAlert } from "lucide-react";

export function SuspendedBanner() {
  return (
    <div className="print:hidden bg-danger-50 border border-danger-100 text-danger-700 px-4 py-3 rounded-md mb-5 flex gap-3 items-start">
      <ShieldAlert size={20} strokeWidth={1.75} className="shrink-0 mt-0.5" />
      <div>
        <div className="font-bold text-sm">Seller account suspended</div>
        <p className="text-[13px] mt-1 text-ink-700">
          Write actions are disabled. Read-only access remains. Contact support to appeal — include the seller ID from your account.
        </p>
      </div>
    </div>
  );
}
