"use client";
import { Printer } from "lucide-react";

// Browser print dialog → save as PDF. Keeps the bundle lean (no PDF lib).
export function PrintTrigger() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-2 h-10 px-4 rounded-md bg-b2b-500 text-white font-semibold hover:bg-navy-800"
    >
      <Printer size={16} strokeWidth={1.75} />
      Download invoice
    </button>
  );
}
