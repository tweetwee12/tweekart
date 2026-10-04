"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Download, X } from "lucide-react";
import { ANDROID_APP } from "@/lib/app-download";

/**
 * "Get the Tweekart app" on every seller page. It offers the customer app —
 * the only app there is; the seller dashboard stays on the website — so the
 * copy says what the app does rather than implying a seller app.
 *
 * Decided in the browser (dismissal lives in localStorage), and hidden for
 * 30 days once closed, like the storefront's GetAppBanner. Renders nothing
 * until mounted, so a dismissed banner never flashes in.
 */
const KEY = "tk_seller_app_banner_dismissed_at";
const HIDE_FOR_MS = 30 * 24 * 60 * 60 * 1000;
const MB = Math.round(ANDROID_APP.sizeBytes / 1024 / 1024);

export function SellerAppBanner() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      const at = Number(localStorage.getItem(KEY) ?? 0);
      if (at && Date.now() - at < HIDE_FOR_MS) return;
    } catch {
      // Storage blocked: show it; closing just won't be remembered.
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
    <div className="mb-5 print:hidden" role="region" aria-label="Get the Tweekart app">
      <div className="relative bg-navy-800 text-white rounded-xl px-4 py-3.5 md:px-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="shrink-0 w-11 h-11 rounded-lg bg-white grid place-items-center overflow-hidden">
          <Image src="/icon.png" alt="" width={44} height={44} className="w-9 h-9 object-contain" />
        </div>
        <div className="min-w-0 flex-1 pr-8 md:pr-0">
          <div className="font-bold text-sm">Get the Tweekart app for Android</div>
          <p className="text-[13px] text-white/75 mt-0.5">
            Shop Tweekart, see your listings the way buyers do, and track orders on your phone. Your seller dashboard stays here on
            the website.
          </p>
        </div>
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <a
            href="/download/android"
            className="h-10 px-4 inline-flex items-center gap-2 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600 shadow-orange"
          >
            <Download size={16} strokeWidth={2} />
            Download APK
          </a>
          <div className="text-[11px] leading-tight text-white/60">
            v{ANDROID_APP.version} · {MB} MB
            <br />
            {ANDROID_APP.minAndroid}+ ·{" "}
            <Link href="/download" className="underline hover:text-white">
              Install help
            </Link>
          </div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Close"
          className="absolute top-2.5 right-2.5 md:static w-8 h-8 grid place-items-center rounded-md text-white/60 hover:text-white hover:bg-white/10"
        >
          <X size={16} strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
