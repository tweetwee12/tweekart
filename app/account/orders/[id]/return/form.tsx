"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2, X } from "lucide-react";
import {
  RETURN_PHOTO_MAX,
  RETURN_PHOTO_MAX_BYTES,
  RETURN_PHOTO_TYPES,
  RETURN_REASONS,
  UPI_RE,
  type ReturnReasonCode
} from "@/lib/return-reasons";

const REASON_COPY: Record<string, string> = {
  reason_too_short: "Please describe the issue in at least 10 characters.",
  reason_too_long: "Please keep the description under 1000 characters.",
  not_found: "Order not found.",
  not_delivered: "This order isn't marked delivered yet.",
  window_closed: "The return window for this order has closed.",
  already_requested: "A return has already been requested for this order.",
  not_authenticated: "Please sign in to continue.",
  not_returnable_reason: "These items can only be returned if they arrived damaged, defective or wrong.",
  no_items: "Choose at least one item to return.",
  invalid_items: "Choose items from this order.",
  photos_required: "Add at least one photo showing the problem.",
  too_many_photos: `Add up to ${RETURN_PHOTO_MAX} photos.`,
  upi_required: "Enter the UPI ID we should send your refund to (for example name@okbank).",
  invalid_reason: "Pick a reason from the list."
};

export type ReturnFormItem = { id: string; name: string; image: string | null; variant: string | null; qty: number };

export function ReturnForm({
  orderId,
  items,
  cod,
  damageOnly
}: {
  orderId: string;
  items: ReturnFormItem[];
  /** Cash on delivery: a money refund needs a UPI ID. */
  cod: boolean;
  /** Only non-returnable items: only damaged/defective/wrong reasons apply. */
  damageOnly: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(() => new Set(items.length === 1 ? [items[0].id] : []));
  const [code, setCode] = useState<ReturnReasonCode | "">("");
  const [resolution, setResolution] = useState<"refund" | "replacement">("refund");
  const [details, setDetails] = useState("");
  const [photos, setPhotos] = useState<Array<{ key: string; preview: string }>>([]);
  const [upi, setUpi] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState(false);

  const reasons = useMemo(() => RETURN_REASONS.filter(r => !damageOnly || r.sellerFault), [damageOnly]);
  const reason = RETURN_REASONS.find(r => r.code === code);
  const needsPhotos = !!reason?.needsPhotos;

  async function addPhotos(input: HTMLInputElement) {
    // Copy the files out, then clear the picker. A file input remembers its
    // last choice and fires no change event when the same photo is picked
    // again, so without this a photo removed by mistake could never be re-added.
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length === 0) return;
    setError(null);
    setUploading(true);
    try {
      for (const file of files.slice(0, RETURN_PHOTO_MAX - photos.length)) {
        if (!(RETURN_PHOTO_TYPES as readonly string[]).includes(file.type)) throw new Error("Use JPG, PNG, WebP or HEIC photos.");
        if (file.size > RETURN_PHOTO_MAX_BYTES) throw new Error("Each photo must be under 8 MB.");
        const presign = await fetch("/api/returns/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ order_id: orderId, content_type: file.type, size: file.size })
        }).then(r => r.json());
        if (!presign.ok) throw new Error("Couldn't upload that photo. Please try again.");
        const put = await fetch(presign.upload_url, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
        if (!put.ok) throw new Error("Couldn't upload that photo. Please try again.");
        setPhotos(p => [...p, { key: presign.key, preview: URL.createObjectURL(file) }]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't upload that photo.");
    } finally {
      setUploading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (selected.size === 0) return setError(REASON_COPY.no_items);
    if (!code) return setError("Pick a reason for the return.");
    if (code === "other" && details.trim().length < 10) return setError(REASON_COPY.reason_too_short);
    if (needsPhotos && photos.length === 0) return setError(REASON_COPY.photos_required);
    if (cod && resolution === "refund" && !UPI_RE.test(upi.trim())) return setError(REASON_COPY.upi_required);

    setSubmitting(true);
    const res = await fetch("/api/returns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: orderId,
        reason: details.trim(),
        reason_code: code,
        resolution,
        item_ids: [...selected],
        photos: photos.map(p => p.key),
        refund_upi: cod && resolution === "refund" ? upi.trim() : null
      })
    });
    const body = await res.json().catch(() => ({}));
    setSubmitting(false);
    if (!res.ok || !body.ok) {
      setError(REASON_COPY[body.reason] ?? "Could not submit the request.");
      return;
    }
    startTransition(() => router.push(`/account/orders/${orderId}`));
  }

  const busy = submitting || isPending || uploading;

  return (
    <form onSubmit={submit} className="bg-white border border-ink-200 rounded-xl p-5 space-y-5">
      <fieldset>
        <legend className="font-bold text-sm mb-2">Which items?</legend>
        <ul className="space-y-2">
          {items.map(it => (
            <li key={it.id}>
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selected.has(it.id)}
                  onChange={e =>
                    setSelected(s => {
                      const n = new Set(s);
                      if (e.target.checked) n.add(it.id);
                      else n.delete(it.id);
                      return n;
                    })
                  }
                  className="w-4 h-4 accent-[var(--tk-orange-500)]"
                />
                {it.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={it.image} alt="" className="w-12 h-12 rounded-md object-cover bg-ink-100" />
                )}
                <span className="text-sm">
                  <span className="font-semibold">{it.name}</span>
                  <span className="block text-[12px] text-ink-500">
                    {[it.variant, `Qty ${it.qty}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      <div>
        <label htmlFor="reason" className="font-bold text-sm block mb-1.5">Reason</label>
        <select
          id="reason"
          value={code}
          onChange={e => setCode(e.target.value as ReturnReasonCode)}
          className="w-full h-10 px-3 rounded-md border border-ink-300 text-sm bg-white"
        >
          <option value="">Choose a reason…</option>
          {reasons.map(r => (
            <option key={r.code} value={r.code}>{r.label}</option>
          ))}
        </select>
      </div>

      <fieldset>
        <legend className="font-bold text-sm mb-1.5">What would you like?</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {(["refund", "replacement"] as const).map(r => (
            <label key={r} className="inline-flex items-center gap-2 cursor-pointer">
              <input type="radio" checked={resolution === r} onChange={() => setResolution(r)} />
              {r === "refund" ? "Refund" : "Replacement (same item)"}
            </label>
          ))}
        </div>
      </fieldset>

      {cod && resolution === "refund" && (
        <div>
          <label htmlFor="upi" className="font-bold text-sm block mb-1.5">UPI ID for your refund</label>
          <input
            id="upi"
            value={upi}
            onChange={e => setUpi(e.target.value)}
            placeholder="name@okbank"
            autoComplete="off"
            className="w-full h-10 px-3 rounded-md border border-ink-300 text-sm"
          />
          <p className="text-[12px] text-ink-500 mt-1">
            You paid cash on delivery, so we refund the money to this UPI ID — not as store credit.
          </p>
        </div>
      )}

      <div>
        <label htmlFor="details" className="font-bold text-sm block mb-1.5">
          Describe the problem {code === "other" ? "" : <span className="font-normal text-ink-500">(optional)</span>}
        </label>
        <textarea
          id="details"
          rows={4}
          maxLength={1000}
          value={details}
          onChange={e => setDetails(e.target.value)}
          className="w-full px-3 py-2 rounded-md border border-ink-300 text-sm"
          placeholder="What's wrong with the item?"
        />
      </div>

      <div>
        <p className="font-bold text-sm mb-1.5">
          Photos {needsPhotos ? <span className="text-danger-700 text-[12px]">required</span> : <span className="font-normal text-ink-500">(optional)</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          {photos.map(p => (
            <div key={p.key} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.preview} alt="" className="w-20 h-20 rounded-md object-cover border border-ink-200" />
              <button
                type="button"
                aria-label="Remove photo"
                onClick={() => {
                  URL.revokeObjectURL(p.preview);
                  setPhotos(ps => ps.filter(x => x.key !== p.key));
                }}
                className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-white border border-ink-300 flex items-center justify-center"
              >
                <X size={12} />
              </button>
            </div>
          ))}
          {photos.length < RETURN_PHOTO_MAX && (
            <label className="w-20 h-20 rounded-md border border-dashed border-ink-300 flex flex-col items-center justify-center text-[11px] text-ink-600 cursor-pointer hover:bg-ink-50">
              {uploading ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
              Add photo
              <input
                type="file"
                accept={RETURN_PHOTO_TYPES.join(",")}
                multiple
                className="sr-only"
                disabled={uploading}
                onChange={e => void addPhotos(e.currentTarget)}
              />
            </label>
          )}
        </div>
        {needsPhotos && (
          <p className="text-[12px] text-ink-500 mt-1">Show the problem clearly — the damage, the wrong item, or what&apos;s missing, with the label if you can.</p>
        )}
      </div>

      {error && <p className="text-[13px] font-semibold text-danger-700">{error}</p>}
      <p className="text-[12px] text-ink-500">Return pickup is free — the seller pays the courier.</p>
      <button
        type="submit"
        disabled={busy}
        className="h-11 px-5 rounded-md bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50"
      >
        {submitting ? "Submitting…" : "Submit request"}
      </button>
    </form>
  );
}
