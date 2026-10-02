"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { SectionError } from "./SectionError";
import { SkeletonBlock } from "./ui";

/** Right-hand drawer over the panel. Escape and the backdrop close it; focus moves in and back. */
export function Drawer({
  open,
  title,
  subtitle,
  onClose,
  children,
  wide = false
}: {
  open: boolean;
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[110]" role="dialog" aria-modal aria-label={title}>
      <div className="absolute inset-0 bg-[rgba(14,33,49,0.55)]" onClick={onClose} />
      <div
        ref={panel}
        tabIndex={-1}
        className={`absolute right-0 top-0 h-full w-full ${wide ? "sm:max-w-[880px]" : "sm:max-w-[640px]"} bg-[var(--bg-page)] shadow-lg flex flex-col outline-none`}
      >
        <header className="h-16 shrink-0 px-4 md:px-5 bg-white border-b border-ink-200 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-display font-extrabold text-lg truncate">{title}</div>
            {subtitle && <div className="text-[12px] text-ink-500 truncate">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-md grid place-items-center text-ink-600 hover:bg-ink-100"
          >
            <X size={18} strokeWidth={2} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-4">{children}</div>
      </div>
    </div>
  );
}

type Loaded<T> = { data: T | null; error: "failed" | "not_found" | null; loading: boolean };

/** Fetches one `{ ok, data }` endpoint for a drawer, with loading, error and retry. */
export function useDrawerData<T>(url: string | null): Loaded<T> & { retry: () => void } {
  const [state, setState] = useState<Loaded<T>>({ data: null, error: null, loading: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    let live = true;
    setState({ data: null, error: null, loading: true });
    fetch(url, { cache: "no-store" })
      .then(async r => {
        const body = (await r.json().catch(() => ({}))) as { ok?: boolean; data?: T; reason?: string };
        if (!live) return;
        if (!r.ok || !body.ok) setState({ data: null, error: body.reason === "not_found" ? "not_found" : "failed", loading: false });
        else setState({ data: body.data ?? null, error: null, loading: false });
      })
      .catch(() => {
        if (live) setState({ data: null, error: "failed", loading: false });
      });
    return () => {
      live = false;
    };
  }, [url, attempt]);
  return { ...state, retry: () => setAttempt(n => n + 1) };
}

/** The drawer body while loading or after a failure. Returns null once there is data. */
export function DrawerState({ loading, error, what, retry }: { loading: boolean; error: string | null; what: string; retry: () => void }) {
  if (loading) {
    return (
      <div className="space-y-3" aria-busy aria-label={`Loading ${what}`}>
        <SkeletonBlock className="h-24 w-full" />
        <SkeletonBlock className="h-40 w-full" />
        <SkeletonBlock className="h-56 w-full" />
      </div>
    );
  }
  if (error === "not_found") return <div className="text-sm text-ink-600 bg-white border border-ink-200 rounded-xl p-5">This {what} no longer exists.</div>;
  if (error) return <SectionError title={what.charAt(0).toUpperCase() + what.slice(1)} onRetry={retry} />;
  return null;
}
