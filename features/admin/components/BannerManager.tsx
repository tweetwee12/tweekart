"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Plus, Trash2 } from "lucide-react";

type Banner = {
  id: string;
  image_url: string;
  title: string | null;
  link_href: string | null;
  placement: string;
  position: number;
  active: boolean;
};

const PLACEMENTS = ["home_hero", "home_strip", "b2b_banner"];

export function BannerManager({ initial }: { initial: Banner[] }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({ image_url: "", title: "", link_href: "", placement: "home_hero", position: 0, active: true });
  const [pending, setPending] = useState(false);

  async function save(payload: Partial<Banner> & { id?: string }) {
    setPending(true);
    await fetch("/api/admin/cms/banners", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    setPending(false);
    router.refresh();
  }

  async function remove(id: string) {
    setPending(true);
    await fetch(`/api/admin/cms/banners?id=${id}`, { method: "DELETE" });
    setPending(false);
    router.refresh();
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      <header className="px-5 py-3 border-b border-ink-100 flex items-center justify-between">
        <h2 className="font-display font-extrabold text-base">Banners</h2>
        <button
          type="button"
          onClick={() => setCreating(c => !c)}
          className="h-9 px-3 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600 inline-flex items-center gap-1"
        >
          <Plus size={14} strokeWidth={1.75} />
          {creating ? "Close" : "Add banner"}
        </button>
      </header>

      {creating && (
        <div className="px-5 py-4 border-b border-ink-100 grid grid-cols-2 gap-3">
          <Field label="Image URL"><input value={draft.image_url} onChange={e => setDraft(d => ({ ...d, image_url: e.target.value }))} className={input()} /></Field>
          <Field label="Title (optional)"><input value={draft.title} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} className={input()} /></Field>
          <Field label="Link href (optional)"><input value={draft.link_href} onChange={e => setDraft(d => ({ ...d, link_href: e.target.value }))} className={input()} /></Field>
          <Field label="Placement">
            <select value={draft.placement} onChange={e => setDraft(d => ({ ...d, placement: e.target.value }))} className={input()}>
              {PLACEMENTS.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Position"><input type="number" min={0} value={draft.position} onChange={e => setDraft(d => ({ ...d, position: Math.max(0, Number(e.target.value) || 0) }))} className={input()} /></Field>
          <div className="flex items-end">
            <label className="inline-flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={draft.active} onChange={e => setDraft(d => ({ ...d, active: e.target.checked }))} className="accent-[var(--tk-orange-500)]" />
              Active
            </label>
          </div>
          <div className="col-span-2 flex justify-end">
            <button
              type="button"
              onClick={async () => { await save(draft); setCreating(false); setDraft({ image_url: "", title: "", link_href: "", placement: "home_hero", position: 0, active: true }); }}
              disabled={pending || !draft.image_url}
              className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-bold disabled:opacity-50 hover:bg-orange-600"
            >
              {pending ? "Saving…" : "Create banner"}
            </button>
          </div>
        </div>
      )}

      <ul className="divide-y divide-ink-100">
        {initial.length === 0 && <li className="text-center py-6 text-sm text-ink-500">No banners yet.</li>}
        {initial.map(b => (
          <li key={b.id} className="px-5 py-3 flex items-center gap-4">
            <div className="w-24 h-14 bg-[var(--bg-page)] rounded overflow-hidden relative shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={b.image_url} alt={b.title ?? "banner"} className="object-cover w-full h-full" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-sm truncate">{b.title ?? b.image_url}</div>
              <div className="text-[12px] text-ink-500">{b.placement} · position {b.position}</div>
            </div>
            <label className="inline-flex items-center gap-2 text-[13px] font-semibold">
              <input
                type="checkbox"
                checked={b.active}
                onChange={e => save({ id: b.id, image_url: b.image_url, placement: b.placement, position: b.position, active: e.target.checked, title: b.title ?? undefined, link_href: b.link_href ?? undefined })}
                className="accent-[var(--tk-orange-500)]"
              />
              Active
            </label>
            <button
              type="button"
              onClick={() => remove(b.id)}
              className="text-ink-500 hover:text-danger-700"
              aria-label="Delete banner"
            >
              <Trash2 size={16} strokeWidth={1.75} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">{label}</label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
function input() {
  return "w-full h-10 px-3 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500";
}
