"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { X } from "lucide-react";

/**
 * "Get the Tweekart app" strip above the header, for phones only — the footer
 * that carries the desktop link is hidden below md (StorefrontFooter). Shown
 * only on Android (the app is Android-only), and decided in the browser so
 * storefront pages stay statically cached. Dismissing it hides it for 30 days.
 */
const KEY = "tk_app_banner_dismissed_at";
const HIDE_FOR_MS = 30 * 24 * 60 * 60 * 1000;

export function GetAppBanner() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!/Android/i.test(navigator.userAgent)) return;
    try {
      const at = Number(localStorage.getItem(KEY) ?? 0);
      if (at && Date.now() - at < HIDE_FOR_MS) return;
    } catch {
      // Storage blocked: show it; dismissing just won't be remembered.
    }
    setShow(true);
  }, []);

  if (!show) return null;

  function dismiss() {
    setShow(false);
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch {}
  }

  return (
    <div className="md:hidden bg-navy-800 text-white print:hidden" role="region" aria-label="Get the Tweekart app">
      <div className="flex items-center gap-3 px-3 py-2">
        <button type="button" onClick={dismiss} aria-label="Close" className="shrink-0 text-white/60 hover:text-white p-1 -m-1">
          <X size={16} strokeWidth={2} />
        </button>
        <div className="shrink-0 w-9 h-9 rounded-lg bg-white grid place-items-center overflow-hidden">
          <Image src="/icon.png" alt="" width={36} height={36} className="w-8 h-8 object-contain" />
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[13px] font-bold truncate">Tweekart app</div>
          <div className="text-[11px] text-white/70 truncate">Track orders, faster checkout</div>
        </div>
        <Link
          href="/download"
          className="shrink-0 h-8 px-3.5 rounded-md bg-orange-500 text-white text-[13px] font-bold inline-flex items-center hover:bg-orange-600"
        >
          Get app
        </Link>
      </div>
    </div>
  );
}
