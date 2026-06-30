"use client";
import { useState } from "react";
import { Copy, Check, Link2, QrCode } from "lucide-react";

// QR is rendered as an <img> backed by api.qrserver.com so we don't ship a
// QR-code dependency. Swap for `qrcode-svg` if you want zero external calls.
function qrUrl(text: string, size = 240): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=8&color=0E2131&bgcolor=FFFFFF&data=${encodeURIComponent(text)}`;
}

export function ReferralCard({ code, baseUrl }: { code: string; baseUrl: string }) {
  // Routes through /login?mode=signup so the existing auth UI handles signup.
  // Attribution itself happens when the seller enters this code on their seller
  // application; an admin approving that application redeems it via
  // redeemSellerReferralCode (see app/api/admin/sellers/applications/[id]/decide).
  const link = `${baseUrl}/login?mode=signup&ref=${encodeURIComponent(code)}`;
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  async function copy(value: string, key: "code" | "link") {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(c => (c === key ? null : c)), 1500);
    } catch {
      // Fallback omitted; clipboard write usually succeeds in agent contexts.
    }
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl p-6 grid grid-cols-1 md:grid-cols-[1fr_auto] gap-6 items-center">
      <div className="space-y-4">
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600">Your referral code</div>
          <div className="flex items-center gap-3 mt-1.5">
            <span className="font-mono font-extrabold text-3xl tracking-wider text-navy-800">{code}</span>
            <button
              type="button"
              onClick={() => copy(code, "code")}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-ink-200 text-[13px] font-semibold hover:bg-ink-100"
            >
              {copied === "code" ? (
                <>
                  <Check size={14} strokeWidth={2} className="text-success-700" /> Copied
                </>
              ) : (
                <>
                  <Copy size={14} strokeWidth={1.75} /> Copy code
                </>
              )}
            </button>
          </div>
        </div>

        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-ink-600 flex items-center gap-1">
            <Link2 size={12} strokeWidth={1.75} /> Shareable link
          </div>
          <div className="flex items-center gap-2 mt-1.5">
            <code className="flex-1 min-w-0 bg-[var(--bg-page)] border border-ink-200 rounded-md px-3 py-2 text-[13px] text-ink-700 truncate">
              {link}
            </code>
            <button
              type="button"
              onClick={() => copy(link, "link")}
              className="h-10 px-3 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600"
            >
              {copied === "link" ? (
                <>
                  <Check size={14} strokeWidth={2} /> Copied
                </>
              ) : (
                <>
                  <Copy size={14} strokeWidth={1.75} /> Copy link
                </>
              )}
            </button>
          </div>
          <p className="text-[12px] text-ink-500 mt-1.5">
            Sellers who sign up with this code are linked to your account for life.
          </p>
        </div>
      </div>

      <div className="flex flex-col items-center gap-2 md:border-l md:border-ink-100 md:pl-6">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-ink-600 flex items-center gap-1">
          <QrCode size={12} strokeWidth={1.75} /> QR
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={qrUrl(link)}
          alt={`QR code for ${link}`}
          width={180}
          height={180}
          className="rounded-md border border-ink-200"
        />
      </div>
    </section>
  );
}
