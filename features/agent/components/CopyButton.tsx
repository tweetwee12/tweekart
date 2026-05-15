"use client";
import { useState } from "react";
import { Copy, Check } from "lucide-react";

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {}
      }}
      className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-ink-200 text-ink-700 text-[12px] font-bold hover:bg-ink-100"
    >
      {copied ? <Check size={14} strokeWidth={2} className="text-success-700" /> : <Copy size={14} strokeWidth={2} />}
      {copied ? "Copied" : label}
    </button>
  );
}
