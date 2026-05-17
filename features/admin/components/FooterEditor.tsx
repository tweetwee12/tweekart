"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import type { FooterPayload, FooterSocialPlatform } from "@/features/cms/types";
import { ImageInput, type ImageInputBanner } from "./ImageInput";

const SOCIAL_PLATFORMS: FooterSocialPlatform[] = ["instagram", "x", "youtube", "facebook", "linkedin"];

function fieldClass() {
  return "h-9 px-3 border border-ink-200 rounded text-sm w-full";
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <header className="px-5 py-3 border-b border-ink-100">
        <h2 className="font-display font-extrabold text-base">{title}</h2>
        {subtitle && <p className="text-[12px] text-ink-500 mt-0.5">{subtitle}</p>}
      </header>
      <div className="p-5 space-y-4">{children}</div>
    </section>
  );
}

function MoveButtons({ idx, length, onMove }: { idx: number; length: number; onMove: (dir: -1 | 1) => void }) {
  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => onMove(-1)}
        disabled={idx === 0}
        aria-label="Move up"
        className="w-6 h-5 text-ink-500 hover:text-orange-600 disabled:opacity-30"
      >
        <ArrowUp size={14} strokeWidth={1.75} className="mx-auto" />
      </button>
      <button
        type="button"
        onClick={() => onMove(1)}
        disabled={idx === length - 1}
        aria-label="Move down"
        className="w-6 h-5 text-ink-500 hover:text-orange-600 disabled:opacity-30"
      >
        <ArrowDown size={14} strokeWidth={1.75} className="mx-auto" />
      </button>
    </div>
  );
}

function moveItem<T>(arr: T[], idx: number, dir: -1 | 1): T[] {
  const next = [...arr];
  const target = idx + dir;
  if (target < 0 || target >= next.length) return arr;
  [next[idx], next[target]] = [next[target], next[idx]];
  return next;
}

export function FooterEditor({
  initial,
  banners
}: {
  initial: FooterPayload;
  banners: ImageInputBanner[];
}) {
  const router = useRouter();
  const [value, setValue] = useState<FooterPayload>(initial);
  const [pending, setPending] = useState(false);
  const [savedAt, setSavedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const dirty = useMemo(() => JSON.stringify(value) !== JSON.stringify(initial), [value, initial]);

  function patch<K extends keyof FooterPayload>(key: K, next: FooterPayload[K]) {
    setValue(v => ({ ...v, [key]: next }));
  }

  async function save() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/footer", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: value })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body?.reason ? `Save failed: ${body.reason}` : "Save failed. Please try again.");
        setPending(false);
        return;
      }
      setSavedAt(Date.now());
      setPending(false);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setPending(false);
    }
  }

  const saved = savedAt > 0 && Date.now() - savedAt < 2000;

  return (
    <div className="space-y-5">
      <div className="sticky top-20 z-10 bg-[var(--bg-page)] py-2 -my-2 flex items-center justify-between">
        <p className="text-[13px] text-ink-500">
          Changes apply to every page that includes the footer. Save to publish.
        </p>
        <div className="flex items-center gap-3">
          {error && <span className="text-[12px] font-semibold text-rose-600">{error}</span>}
          {saved && !error && <span className="text-[12px] font-semibold text-emerald-600">Saved</span>}
          <button
            type="button"
            onClick={save}
            disabled={!dirty || pending}
            className="h-9 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold disabled:opacity-50 hover:bg-orange-600"
          >
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      {/* Card 1 — Brand */}
      <Card title="Brand" subtitle="Shown next to the logo at the start of the footer.">
        <label className="block">
          <span className="text-[12px] font-semibold text-ink-600 mb-1 inline-block">Tagline</span>
          <textarea
            value={value.tagline}
            onChange={e => patch("tagline", e.target.value)}
            rows={3}
            className="w-full px-3 py-2 border border-ink-200 rounded text-sm"
            maxLength={400}
          />
        </label>
      </Card>

      {/* Card 2 — Link columns */}
      <Card title="Link columns" subtitle="Up to 8 columns. Empty columns are hidden.">
        <div className="space-y-4">
          {value.columns.map((col, ci) => (
            <div key={ci} className="border border-ink-200 rounded-lg p-3">
              <div className="flex items-start gap-2">
                <MoveButtons
                  idx={ci}
                  length={value.columns.length}
                  onMove={dir => patch("columns", moveItem(value.columns, ci, dir))}
                />
                <input
                  value={col.heading}
                  onChange={e =>
                    patch(
                      "columns",
                      value.columns.map((c, i) => (i === ci ? { ...c, heading: e.target.value } : c))
                    )
                  }
                  placeholder="Column heading"
                  className={fieldClass() + " font-semibold"}
                />
                <button
                  type="button"
                  onClick={() =>
                    patch(
                      "columns",
                      value.columns.filter((_, i) => i !== ci)
                    )
                  }
                  aria-label="Delete column"
                  className="h-9 px-2 text-rose-600 hover:bg-rose-50 rounded"
                >
                  <Trash2 size={16} strokeWidth={1.75} />
                </button>
              </div>

              <ul className="mt-3 space-y-2 ml-8">
                {col.links.map((link, li) => (
                  <li key={li} className="flex items-center gap-2">
                    <MoveButtons
                      idx={li}
                      length={col.links.length}
                      onMove={dir =>
                        patch(
                          "columns",
                          value.columns.map((c, i) =>
                            i === ci ? { ...c, links: moveItem(c.links, li, dir) } : c
                          )
                        )
                      }
                    />
                    <input
                      value={link.label}
                      onChange={e =>
                        patch(
                          "columns",
                          value.columns.map((c, i) =>
                            i === ci
                              ? {
                                  ...c,
                                  links: c.links.map((l, j) => (j === li ? { ...l, label: e.target.value } : l))
                                }
                              : c
                          )
                        )
                      }
                      placeholder="Label"
                      className={fieldClass()}
                    />
                    <input
                      value={link.href}
                      onChange={e =>
                        patch(
                          "columns",
                          value.columns.map((c, i) =>
                            i === ci
                              ? {
                                  ...c,
                                  links: c.links.map((l, j) => (j === li ? { ...l, href: e.target.value } : l))
                                }
                              : c
                          )
                        )
                      }
                      placeholder="/path or https://…"
                      className={fieldClass()}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        patch(
                          "columns",
                          value.columns.map((c, i) =>
                            i === ci ? { ...c, links: c.links.filter((_, j) => j !== li) } : c
                          )
                        )
                      }
                      aria-label="Delete link"
                      className="h-9 px-2 text-rose-600 hover:bg-rose-50 rounded"
                    >
                      <Trash2 size={16} strokeWidth={1.75} />
                    </button>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() =>
                  patch(
                    "columns",
                    value.columns.map((c, i) =>
                      i === ci ? { ...c, links: [...c.links, { label: "", href: "" }] } : c
                    )
                  )
                }
                className="mt-3 ml-8 text-[12px] font-bold text-orange-600 inline-flex items-center gap-1 hover:text-orange-700"
              >
                <Plus size={14} strokeWidth={2} />
                Add link
              </button>
            </div>
          ))}

          <button
            type="button"
            disabled={value.columns.length >= 8}
            onClick={() =>
              patch("columns", [...value.columns, { heading: "New column", links: [] }])
            }
            className="text-[13px] font-bold text-orange-600 inline-flex items-center gap-1 hover:text-orange-700 disabled:opacity-50"
          >
            <Plus size={14} strokeWidth={2} />
            Add column
          </button>
        </div>
      </Card>

      {/* Card 3 — Social */}
      <Card title="Social icons" subtitle="Empty list hides this row.">
        <ul className="space-y-2">
          {value.social.map((s, i) => (
            <li key={i} className="flex items-center gap-2">
              <select
                value={s.platform}
                onChange={e =>
                  patch(
                    "social",
                    value.social.map((x, j) =>
                      j === i ? { ...x, platform: e.target.value as FooterSocialPlatform } : x
                    )
                  )
                }
                className={fieldClass() + " max-w-[160px]"}
              >
                {SOCIAL_PLATFORMS.map(p => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <input
                value={s.url}
                onChange={e =>
                  patch(
                    "social",
                    value.social.map((x, j) => (j === i ? { ...x, url: e.target.value } : x))
                  )
                }
                placeholder="https://…"
                className={fieldClass()}
              />
              <button
                type="button"
                onClick={() => patch("social", value.social.filter((_, j) => j !== i))}
                aria-label="Delete social link"
                className="h-9 px-2 text-rose-600 hover:bg-rose-50 rounded"
              >
                <Trash2 size={16} strokeWidth={1.75} />
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => patch("social", [...value.social, { platform: "instagram", url: "" }])}
          className="text-[13px] font-bold text-orange-600 inline-flex items-center gap-1 hover:text-orange-700"
        >
          <Plus size={14} strokeWidth={2} />
          Add social link
        </button>
      </Card>

      {/* Card 4 — Payment icons */}
      <Card title="Payment icons" subtitle="Visa, Mastercard, UPI etc. Empty list hides this row.">
        <ul className="space-y-3">
          {value.payment_icons.map((p, i) => (
            <li key={i} className="grid grid-cols-[1fr_180px_auto] gap-2 items-start">
              <ImageInput
                value={p.image_url}
                onChange={next =>
                  patch(
                    "payment_icons",
                    value.payment_icons.map((x, j) => (j === i ? { ...x, image_url: next } : x))
                  )
                }
                banners={banners}
              />
              <input
                value={p.alt}
                onChange={e =>
                  patch(
                    "payment_icons",
                    value.payment_icons.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x))
                  )
                }
                placeholder="Alt text (e.g. Visa)"
                className={fieldClass()}
              />
              <button
                type="button"
                onClick={() =>
                  patch("payment_icons", value.payment_icons.filter((_, j) => j !== i))
                }
                aria-label="Delete payment icon"
                className="h-9 px-2 text-rose-600 hover:bg-rose-50 rounded"
              >
                <Trash2 size={16} strokeWidth={1.75} />
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => patch("payment_icons", [...value.payment_icons, { image_url: "", alt: "" }])}
          className="text-[13px] font-bold text-orange-600 inline-flex items-center gap-1 hover:text-orange-700"
        >
          <Plus size={14} strokeWidth={2} />
          Add payment icon
        </button>
      </Card>

      {/* Card 5 — App store badges */}
      <Card title="App store badges" subtitle="Leave either side blank to hide it.">
        <div className="grid grid-cols-2 gap-5">
          <div className="space-y-2">
            <span className="text-[12px] font-semibold text-ink-600">Google Play</span>
            <ImageInput
              value={value.app_badges.google_play_image_url ?? ""}
              onChange={next => patch("app_badges", { ...value.app_badges, google_play_image_url: next || undefined })}
              banners={banners}
            />
            <input
              value={value.app_badges.google_play_href ?? ""}
              onChange={e => patch("app_badges", { ...value.app_badges, google_play_href: e.target.value || undefined })}
              placeholder="https://play.google.com/…"
              className={fieldClass()}
            />
          </div>
          <div className="space-y-2">
            <span className="text-[12px] font-semibold text-ink-600">App Store</span>
            <ImageInput
              value={value.app_badges.app_store_image_url ?? ""}
              onChange={next => patch("app_badges", { ...value.app_badges, app_store_image_url: next || undefined })}
              banners={banners}
            />
            <input
              value={value.app_badges.app_store_href ?? ""}
              onChange={e => patch("app_badges", { ...value.app_badges, app_store_href: e.target.value || undefined })}
              placeholder="https://apps.apple.com/…"
              className={fieldClass()}
            />
          </div>
        </div>
      </Card>

      {/* Card 6 — Legal */}
      <Card title="Legal row" subtitle="Bottom of the footer.">
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-[12px] font-semibold text-ink-600 mb-1 inline-block">Copyright text</span>
            <input
              value={value.legal.copyright_text}
              onChange={e => patch("legal", { ...value.legal, copyright_text: e.target.value })}
              className={fieldClass()}
            />
          </label>
          <label className="block">
            <span className="text-[12px] font-semibold text-ink-600 mb-1 inline-block">GST text</span>
            <input
              value={value.legal.gst_text}
              onChange={e => patch("legal", { ...value.legal, gst_text: e.target.value })}
              className={fieldClass()}
            />
          </label>
          <label className="block">
            <span className="text-[12px] font-semibold text-ink-600 mb-1 inline-block">Privacy URL</span>
            <input
              value={value.legal.privacy_href}
              onChange={e => patch("legal", { ...value.legal, privacy_href: e.target.value })}
              placeholder="/privacy"
              className={fieldClass()}
            />
          </label>
          <label className="block">
            <span className="text-[12px] font-semibold text-ink-600 mb-1 inline-block">Terms URL</span>
            <input
              value={value.legal.terms_href}
              onChange={e => patch("legal", { ...value.legal, terms_href: e.target.value })}
              placeholder="/terms"
              className={fieldClass()}
            />
          </label>
        </div>
      </Card>
    </div>
  );
}
