"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, FlaskConical, ImagePlus, Loader2, Moon, Plus, Send, Sparkles, X } from "lucide-react";
import { PUSH_TEMPLATES, placeholdersIn, type PushTemplate } from "@/features/notifications/push-templates";

type Key = "A" | "B";
type Draft = { title: string; body: string; imageUrl: string };
type Errors = Record<string, string | undefined>;

const EMPTY: Draft = { title: "", body: "", imageUrl: "" };

const FIELD = "w-full rounded-md border border-ink-200 px-3 py-2 text-sm focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100";
const LABEL = "text-[11px] font-bold uppercase tracking-wider text-ink-600";

const TONE_STYLE: Record<PushTemplate["tone"], string> = {
  Urgent: "bg-danger-50 text-danger-700",
  Playful: "bg-orange-50 text-orange-700",
  Festive: "bg-warning-50 text-warning-700",
  FOMO: "bg-ink-100 text-ink-700"
};

const UPLOAD_ERRORS: Record<string, string> = {
  unsupported_type: "Use a JPG, PNG or WebP image.",
  too_large: "Keep it under 1 MB — Android drops larger notification images.",
  storage_unavailable: "Image storage is not configured.",
  presign_failed: "Could not start the upload. Try again."
};

const whenFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** IST hour of a moment: quiet hours are judged in India time, whatever the admin's clock says. */
function istHour(d: Date): number {
  return Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(d));
}

/** The value for a datetime-local input, in the browser's own time zone. */
function localInputValue(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Compose an app push campaign (/api/admin/push/campaign): pick a template,
// fill its [PLACEHOLDERS], optionally add variant B for an A/B test, send now
// or schedule it, and "Send test to me" first.
export function PushCampaignForm({ audience }: { audience: number }) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<Record<Key, Draft>>({ A: { ...EMPTY }, B: { ...EMPTY } });
  const [hasB, setHasB] = useState(false);
  const [active, setActive] = useState<Key>("A");
  const [route, setRoute] = useState("/");
  const [abMode, setAbMode] = useState<"split" | "winner">("winner");
  const [testPercent, setTestPercent] = useState(20);
  const [winnerHours, setWinnerHours] = useState(4);
  const [timing, setTiming] = useState<"now" | "later">("now");
  const [sendAt, setSendAt] = useState(() => localInputValue(new Date(Date.now() + 60 * 60_000)));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState<"test" | "all" | null>(null);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const keys: Key[] = hasB ? ["A", "B"] : ["A"];
  const d = drafts[active];
  const unfilled = [...new Set(keys.flatMap(k => placeholdersIn(`${drafts[k].title} ${drafts[k].body}`)))];
  const when = timing === "later" ? new Date(sendAt) : new Date();
  const whenValid = timing === "now" || !Number.isNaN(when.getTime());
  const quiet = whenValid && (istHour(when) >= 22 || istHour(when) < 8);

  function patch(k: Key, p: Partial<Draft>) {
    setDrafts(prev => ({ ...prev, [k]: { ...prev[k], ...p } }));
    setErrors(e => ({ ...e, [`${k}.title`]: p.title !== undefined ? undefined : e[`${k}.title`], [`${k}.body`]: p.body !== undefined ? undefined : e[`${k}.body`] }));
  }

  function applyTemplate(t: PushTemplate) {
    patch(active, { title: t.title, body: t.body });
    if (active === "A") setRoute(t.route);
    setNotice(null);
  }

  function addB() {
    setHasB(true);
    // Start B from A, so the admin changes just the one thing being tested.
    setDrafts(prev => ({ ...prev, B: prev.B.title || prev.B.body ? prev.B : { ...prev.A } }));
    setActive("B");
  }

  function removeB() {
    setHasB(false);
    setActive("A");
  }

  async function upload(file: File) {
    const k = active;
    setUploading(true);
    setErrors(e => ({ ...e, [`${k}.image_url`]: undefined }));
    try {
      const res = await fetch("/api/admin/cms/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, content_type: file.type, size: file.size, folder: "push" })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setErrors(e => ({ ...e, [`${k}.image_url`]: UPLOAD_ERRORS[data.reason] ?? "Upload failed. Try again." }));
        return;
      }
      const put = await fetch(data.upload_url, { method: "PUT", headers: { "Content-Type": data.content_type }, body: file });
      if (!put.ok) {
        setErrors(e => ({ ...e, [`${k}.image_url`]: "Upload failed. Try again." }));
        return;
      }
      patch(k, { imageUrl: data.public_url });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function send(target: "test" | "all") {
    if (unfilled.length) {
      setNotice(`Replace ${unfilled.join(", ")} with your offer first.`);
      return;
    }
    if (target === "all") {
      const what = timing === "later" ? `Schedule this for ${whenFmt.format(when)} (IST)` : `Send this to ${audience} app user${audience === 1 ? "" : "s"} now`;
      const ab = hasB ? (abMode === "winner" ? ` — A/B test on ${testPercent}%, winner to the rest after ${winnerHours} h` : " — A/B split 50/50") : "";
      if (!confirm(`${what}${ab}?${timing === "now" ? " This cannot be undone." : ""}`)) return;
    }
    setBusy(target);
    setErrors({});
    setNotice(null);
    const res = await fetch("/api/admin/push/campaign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        route,
        variants: keys.map(k => ({ title: drafts[k].title, body: drafts[k].body, image_url: drafts[k].imageUrl })),
        ab_mode: abMode,
        test_percent: testPercent,
        winner_after_hours: winnerHours,
        send_at: target === "all" && timing === "later" ? when.toISOString() : null,
        audience: target
      })
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok || !data.ok) {
      if (data.errors) {
        setErrors(data.errors);
        const first = Object.keys(data.errors)[0] ?? "";
        if (first.startsWith("B.")) setActive("B");
        else if (first.startsWith("A.")) setActive("A");
      } else setNotice(data.reason === "forbidden" ? "Only admins can send campaigns." : "Could not send. Please try again.");
      return;
    }
    if (target === "test") {
      setNotice(`Test sent to your own devices${hasB ? " — both variants" : ""}. Sign in to the app with this admin account to receive it.`);
    } else if (data.scheduled) {
      setNotice(`Scheduled for ${whenFmt.format(new Date(data.send_at))} (IST). It is listed below; you can cancel it until then.`);
    } else {
      setNotice(
        hasB && abMode === "winner"
          ? `A/B test started on ${testPercent}% of ${data.targeted} app users. The winner goes to everyone else in ${winnerHours} h.`
          : `Sending to ${data.targeted} app user${data.targeted === 1 ? "" : "s"}. It can take a few minutes to reach everyone.`
      );
    }
    router.refresh();
  }

  const err = (f: string) => errors[`${active}.${f}`];

  return (
    <div className="space-y-5">
      {/* Templates */}
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <div className="flex items-center gap-2 mb-1">
          <Sparkles size={16} strokeWidth={1.75} className="text-orange-600" />
          <h2 className="font-display font-extrabold text-base">Recommended templates</h2>
        </div>
        <p className="text-[13px] text-ink-600 mb-4">
          Pick one to fill {hasB ? <b>variant {active}</b> : "the message"}, then replace the <b>[BRACKETED]</b> parts with your offer. Everything stays editable.
        </p>
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {PUSH_TEMPLATES.map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => applyTemplate(t)}
              className="text-left border border-ink-200 rounded-lg p-3 hover:border-orange-300 hover:bg-orange-50/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-ink-900">{t.label}</span>
                <span className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-pill ${TONE_STYLE[t.tone]}`}>{t.tone}</span>
              </div>
              <div className="text-[13px] font-semibold text-ink-800 mt-1.5 line-clamp-1">{t.title}</div>
              <div className="text-[12px] text-ink-600 mt-0.5 line-clamp-2">{t.body}</div>
            </button>
          ))}
        </div>
      </section>

      <div className="grid md:grid-cols-[1fr_320px] gap-5 items-start">
        <div className="bg-white border border-ink-200 rounded-xl p-5 space-y-4 min-w-0">
          {/* Variant tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {keys.map(k => (
              <button
                key={k}
                type="button"
                onClick={() => setActive(k)}
                className={`h-9 px-3 rounded-md text-sm font-bold border ${active === k ? "bg-navy-800 text-white border-navy-800" : "bg-white text-ink-700 border-ink-200 hover:bg-ink-100"}`}
              >
                {hasB ? `Variant ${k}` : "Message"}
                {(errors[`${k}.title`] || errors[`${k}.body`]) && <span className="ml-1 text-danger-500">•</span>}
              </button>
            ))}
            {hasB ? (
              <button type="button" onClick={removeB} className="h-9 px-2 inline-flex items-center gap-1 rounded-md text-[13px] font-semibold text-ink-600 hover:bg-ink-100">
                <X size={14} strokeWidth={2} /> Remove B
              </button>
            ) : (
              <button type="button" onClick={addB} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-dashed border-ink-300 text-[13px] font-bold text-ink-700 hover:bg-ink-100">
                <Plus size={14} strokeWidth={2} /> Add variant B (A/B test)
              </button>
            )}
          </div>

          <label className="block">
            <span className={LABEL}>Title{hasB ? ` · ${active}` : ""}</span>
            <input className={`${FIELD} mt-1`} value={d.title} maxLength={65} onChange={e => patch(active, { title: e.target.value })} placeholder="Flash sale starts now" />
            <div className="flex justify-between text-[11px] text-ink-500">
              <span className="text-danger-700 font-semibold">{err("title")}</span>
              <span>{65 - d.title.length} left</span>
            </div>
          </label>
          <label className="block">
            <span className={LABEL}>Message{hasB ? ` · ${active}` : ""}</span>
            <textarea
              className={`${FIELD} mt-1`}
              rows={3}
              maxLength={240}
              value={d.body}
              onChange={e => patch(active, { body: e.target.value })}
              placeholder="Up to 60% off kurtis and sarees until midnight. Use code FESTIVE15 for an extra 15% off."
            />
            <div className="flex justify-between text-[11px] text-ink-500">
              <span className="text-danger-700 font-semibold">{err("body")}</span>
              <span>{240 - d.body.length} left</span>
            </div>
          </label>

          <div>
            <span className={LABEL}>Image{hasB ? ` · ${active}` : ""} (optional)</span>
            <p className="text-[12px] text-ink-500 mt-0.5">Wide 2:1 works best (e.g. 1024 × 512). JPG, PNG or WebP, under 1 MB.</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) void upload(f);
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-sm font-bold text-ink-800 hover:bg-ink-100 disabled:opacity-50"
              >
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={15} strokeWidth={1.75} />}
                {uploading ? "Uploading…" : d.imageUrl ? "Replace image" : "Upload image"}
              </button>
              {d.imageUrl && (
                <button
                  type="button"
                  onClick={() => patch(active, { imageUrl: "" })}
                  className="h-10 px-3 inline-flex items-center gap-1 rounded-md text-sm font-semibold text-ink-600 hover:bg-ink-100"
                >
                  <X size={14} strokeWidth={2} /> Remove
                </button>
              )}
            </div>
            <input className={`${FIELD} mt-2 text-[12px]`} value={d.imageUrl} onChange={e => patch(active, { imageUrl: e.target.value })} placeholder="…or paste an https:// image link" />
            {err("image_url") && <div className="text-[12px] text-danger-700 font-semibold mt-1">{err("image_url")}</div>}
          </div>

          {unfilled.length > 0 && (
            <div className="text-[13px] font-semibold text-warning-700 bg-warning-50 rounded-md px-3 py-2">Fill in {unfilled.join(", ")} before sending.</div>
          )}

          <label className="block">
            <span className={LABEL}>Opens</span>
            <input className={`${FIELD} mt-1 font-mono`} value={route} onChange={e => setRoute(e.target.value)} placeholder="/category/womens-apparel" />
            <span className="text-[12px] text-ink-500">
              A page on tweekart.com{hasB ? ", the same for both variants" : ""}, e.g. <code>/</code>, <code>/category/womens-apparel</code>, <code>/products?q=diwali</code>.
            </span>
            {errors.route && <div className="text-[12px] text-danger-700 font-semibold">{errors.route}</div>}
          </label>

          {/* A/B settings */}
          {hasB && (
            <fieldset className="border border-ink-200 rounded-lg p-4 space-y-3">
              <legend className="px-1 flex items-center gap-1.5 text-[13px] font-bold text-ink-800">
                <FlaskConical size={14} strokeWidth={1.75} /> A/B test
              </legend>
              <label className="flex items-start gap-2 text-sm">
                <input type="radio" name="ab" className="mt-1 accent-orange-500" checked={abMode === "winner"} onChange={() => setAbMode("winner")} />
                <span>
                  <b>Test first, then send the winner</b>
                  <span className="block text-[12px] text-ink-600">
                    Send A and B to{" "}
                    <select className="border border-ink-200 rounded px-1 py-0.5 text-[12px]" value={testPercent} onChange={e => setTestPercent(Number(e.target.value))} disabled={abMode !== "winner"}>
                      {[10, 20, 30, 40, 50].map(p => (
                        <option key={p} value={p}>{p}%</option>
                      ))}
                    </select>{" "}
                    of the audience; after{" "}
                    <select className="border border-ink-200 rounded px-1 py-0.5 text-[12px]" value={winnerHours} onChange={e => setWinnerHours(Number(e.target.value))} disabled={abMode !== "winner"}>
                      {[1, 2, 4, 6, 12, 24, 48].map(h => (
                        <option key={h} value={h}>{h} h</option>
                      ))}
                    </select>{" "}
                    the one with the higher open rate goes to everyone else.
                  </span>
                  {errors.test_percent && <span className="block text-[12px] text-danger-700 font-semibold">{errors.test_percent}</span>}
                  {errors.winner_after_hours && <span className="block text-[12px] text-danger-700 font-semibold">{errors.winner_after_hours}</span>}
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input type="radio" name="ab" className="mt-1 accent-orange-500" checked={abMode === "split"} onChange={() => setAbMode("split")} />
                <span>
                  <b>Split everyone 50/50</b>
                  <span className="block text-[12px] text-ink-600">Half get A, half get B. Compare the results in Push analytics.</span>
                </span>
              </label>
              <p className="text-[11px] text-ink-500">Change one thing at a time (title, image or offer), so you know what made the difference.</p>
            </fieldset>
          )}

          {/* When */}
          <fieldset className="border border-ink-200 rounded-lg p-4 space-y-3">
            <legend className="px-1 flex items-center gap-1.5 text-[13px] font-bold text-ink-800">
              <CalendarClock size={14} strokeWidth={1.75} /> When
            </legend>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" name="when" className="accent-orange-500" checked={timing === "now"} onChange={() => setTiming("now")} /> Send now
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="when" className="accent-orange-500" checked={timing === "later"} onChange={() => setTiming("later")} /> Schedule
              </label>
            </div>
            {timing === "later" && (
              <div>
                <input type="datetime-local" className={`${FIELD} max-w-[260px]`} value={sendAt} min={localInputValue(new Date())} onChange={e => setSendAt(e.target.value)} />
                <div className="text-[12px] text-ink-600 mt-1">{whenValid ? `${whenFmt.format(when)} IST` : "Pick a date and time"}</div>
                {errors.send_at && <div className="text-[12px] text-danger-700 font-semibold">{errors.send_at}</div>}
              </div>
            )}
            {quiet && (
              <div className="flex items-start gap-2 text-[12px] font-semibold text-warning-700 bg-warning-50 rounded-md px-3 py-2">
                <Moon size={14} strokeWidth={2} className="mt-0.5 shrink-0" />
                That is between 10 pm and 8 am in India. Late-night offers annoy people and raise opt-outs — consider 11 am–1 pm or 7–9 pm.
              </div>
            )}
          </fieldset>

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={() => send("test")}
              disabled={busy !== null || uploading}
              className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-sm font-bold text-ink-800 hover:bg-ink-100 disabled:opacity-50"
            >
              {busy === "test" && <Loader2 size={14} className="animate-spin" />}
              Send test to me{hasB ? " (A and B)" : ""}
            </button>
            <button
              type="button"
              onClick={() => send("all")}
              disabled={busy !== null || uploading || (timing === "now" && audience === 0) || !whenValid}
              className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50"
            >
              {busy === "all" ? <Loader2 size={14} className="animate-spin" /> : timing === "later" ? <CalendarClock size={14} strokeWidth={2} /> : <Send size={14} strokeWidth={2} />}
              {timing === "later" ? "Schedule" : hasB && abMode === "winner" ? `Start A/B test (${audience})` : `Send to everyone (${audience})`}
            </button>
          </div>
          {notice && <div className="text-[13px] font-semibold text-ink-700 bg-ink-50 rounded-md px-3 py-2">{notice}</div>}
        </div>

        {/* How it looks on the phone. */}
        <div className="bg-ink-900 rounded-xl p-4 md:sticky md:top-24">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-400 mb-2">Preview{hasB ? ` · variant ${active}` : ""}</div>
          <div className="bg-white rounded-lg p-3 shadow">
            <div className="flex items-center gap-1.5 text-[11px] text-ink-500">
              <span className="w-4 h-4 rounded-full bg-orange-500 inline-block" /> Tweekart · now
            </div>
            <div className="font-bold text-sm text-ink-900 mt-1">{d.title || "Title"}</div>
            <div className="text-[13px] text-ink-700 leading-snug">{d.body || "Your message appears here."}</div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {d.imageUrl && <img src={d.imageUrl} alt="" className="mt-2 rounded-md w-full aspect-[2/1] object-cover" />}
          </div>
          <p className="text-[11px] text-ink-400 mt-2">Android shows the image when the notification is expanded.</p>
        </div>
      </div>
    </div>
  );
}
