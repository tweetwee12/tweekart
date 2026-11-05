"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { gstRegisterVerdict, type GstRegisterFailure, type GstRegisterRecord } from "@/lib/gst/register";

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export type GstRegisterState =
  | { kind: "idle" }
  | { kind: "checking"; gstin: string }
  | { kind: "result"; gstin: string; record: GstRegisterRecord }
  | { kind: "failed"; gstin: string; reason: GstRegisterFailure };

/**
 * Asks the GST register about a GSTIN once it is complete (migration 101).
 *
 * Debounced, and only for a well-formed GSTIN, so typing does not fire a
 * lookup per keystroke; the server caches, so going back to a GSTIN already
 * checked costs nothing either.
 */
export function useGstRegisterCheck(value: string): GstRegisterState {
  const gstin = value.trim().toUpperCase();
  const [state, setState] = useState<GstRegisterState>({ kind: "idle" });

  useEffect(() => {
    if (!GSTIN_RE.test(gstin)) {
      setState({ kind: "idle" });
      return;
    }
    let cancelled = false;
    setState({ kind: "checking", gstin });
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/seller/gst/register?gstin=${encodeURIComponent(gstin)}`);
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; record?: GstRegisterRecord; reason?: GstRegisterFailure };
        if (cancelled) return;
        if (data.ok && data.record) setState({ kind: "result", gstin, record: data.record });
        else setState({ kind: "failed", gstin, reason: data.reason ?? "unavailable" });
      } catch {
        if (!cancelled) setState({ kind: "failed", gstin, reason: "unavailable" });
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [gstin]);

  return state;
}

/**
 * The register's answer as something the applicant has to fix, or null.
 *
 * Only the register's own verdict counts: an outage, a missing key or the
 * daily cap say nothing about the GSTIN, so they never block — the server
 * makes the same call and lets those applications through unchecked.
 */
export function gstRegisterBlockingError(state: GstRegisterState): string | null {
  if (state.kind === "failed" && state.reason === "invalid_gstin") {
    return "This isn't a valid GSTIN. Check it for a typo — often the last character.";
  }
  if (state.kind !== "result") return null;
  const verdict = gstRegisterVerdict(state.record);
  if (verdict === "not_found") {
    return "This GSTIN isn't on the GST register. Check it for a typo, or leave the field blank.";
  }
  if (verdict === "inactive") {
    return `This GSTIN is ${state.record.status?.toLowerCase() ?? "not active"} on the GST register. Use an active GSTIN, or leave the field blank.`;
  }
  return null;
}

/** One line under the GSTIN field: checking, whose it is, or why it can't be used. */
export function GstRegisterStatus({ state }: { state: GstRegisterState }) {
  if (state.kind === "idle") return null;

  if (state.kind === "checking") {
    return (
      <p className="text-ink-500 text-xs mt-1 inline-flex items-center gap-1">
        <Loader2 size={12} className="animate-spin" />
        Checking the GST register…
      </p>
    );
  }

  const blocking = gstRegisterBlockingError(state);
  if (blocking) {
    return (
      <p className="text-danger-700 text-xs mt-1 font-semibold flex gap-1">
        <AlertTriangle size={13} strokeWidth={2} className="shrink-0 mt-px" />
        <span>{blocking}</span>
      </p>
    );
  }

  if (state.kind === "failed") {
    return (
      <p className="text-ink-500 text-xs mt-1">
        We couldn&apos;t check the GST register just now. You can still apply — we&apos;ll check it while reviewing your application.
      </p>
    );
  }

  const r = state.record;
  const name = r.trade_name && r.trade_name.toUpperCase() !== r.legal_name?.toUpperCase()
    ? `${r.legal_name ?? ""} (${r.trade_name})`
    : (r.legal_name ?? r.trade_name ?? "a registered business");
  return (
    <p className="text-ink-700 text-xs mt-1 flex gap-1">
      <CheckCircle2 size={13} strokeWidth={2} className="shrink-0 mt-px text-success-700" />
      <span>
        Registered to <b>{name}</b>
        {r.status ? ` · ${r.status}` : ""}. If that isn&apos;t your business, check the number.
      </span>
    </p>
  );
}
