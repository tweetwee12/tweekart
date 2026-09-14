"use client";
import { Printer } from "lucide-react";

// Browser print dialog → print, or "Save as PDF" for a downloadable sheet.
// Same approach as the seller invoice: no PDF library in the bundle.
export function PrintLabelsButton({ count }: { count: number }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-2 h-10 px-4 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600"
    >
      <Printer size={16} strokeWidth={1.75} />
      Print / download {count} {count === 1 ? "label" : "labels"}
    </button>
  );
}
