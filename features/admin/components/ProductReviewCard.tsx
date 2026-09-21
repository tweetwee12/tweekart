"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { Check, PackageX, X } from "lucide-react";
import { rupees } from "@/lib/format";
import { RejectionDialog } from "./RejectionDialog";

type Product = {
  id: string;
  name: string;
  description: string | null;
  condition: "new" | "refurbished";
  price: number;
  mrp: number;
  stock: number;
  images: string[];
  specs: Record<string, string>;
  approval_status: "pending" | "approved" | "rejected";
  rejection_reason: string | null;
  seller: { user_id: string; business_name: string } | null;
  category: { name: string } | null;
  /** No box size/weight: cannot be approved until someone adds them. */
  package_missing?: boolean;
};

export function ProductReviewCard({ product }: { product: Product }) {
  const router = useRouter();
  const [pending, setPending] = useState<"approve" | "reject" | null>(null);
  const [showReject, setShowReject] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function approve() {
    setPending("approve");
    setError(null);
    const res = await fetch(`/api/admin/products/${product.id}/approve`, { method: "POST" });
    const data = await res.json().catch(() => ({ ok: false }));
    setPending(null);
    if (!data.ok) {
      setError(data.message ?? "Couldn't approve this product.");
      return;
    }
    router.refresh();
  }

  async function reject(reason: string) {
    setPending("reject");
    await fetch(`/api/admin/products/${product.id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason })
    });
    setPending(null);
    setShowReject(false);
    router.refresh();
  }

  return (
    <article className="bg-white border border-ink-200 rounded-xl p-5 grid md:grid-cols-[180px_1fr_220px] gap-5">
      <div className="flex md:flex-col gap-2">
        {product.images.slice(0, 4).map((src, i) => (
          <div key={i} className="aspect-square bg-[var(--bg-page)] rounded-md border border-ink-100 overflow-hidden relative">
            <Image src={src} alt={`${product.name} ${i + 1}`} fill className="object-contain p-2" />
          </div>
        ))}
        {product.images.length === 0 && (
          <div className="aspect-square bg-ink-100 rounded-md flex items-center justify-center text-ink-500 text-xs">No images</div>
        )}
      </div>

      <div>
        <div className="text-[11px] text-ink-500 uppercase tracking-wider font-bold">
          {product.category?.name ?? "Uncategorized"} · {product.condition === "refurbished" ? "Refurbished" : "New"}
        </div>
        <h2 className="font-display font-extrabold text-xl mt-1">{product.name}</h2>
        <p className="text-[13px] text-ink-700 mt-2 line-clamp-4">{product.description}</p>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 mt-3 text-[13px]">
          <Stat label="Price" value={rupees(product.price)} />
          <Stat label="MRP" value={rupees(product.mrp)} />
          <Stat label="Stock" value={product.stock.toString()} />
          <Stat label="Seller" value={product.seller?.business_name ?? "—"} />
        </dl>

        {Object.keys(product.specs ?? {}).length > 0 && (
          <details className="mt-3">
            <summary className="text-[12px] font-semibold text-orange-600 cursor-pointer">Product details</summary>
            <table className="text-[12px] mt-2 w-full">
              <tbody>
                {Object.entries(product.specs).map(([k, v]) => (
                  <tr key={k}>
                    <td className="py-1 text-ink-500 w-32">{k}</td>
                    <td className="py-1 text-ink-900 font-semibold">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={approve}
          disabled={!!pending || product.package_missing}
          className="h-11 px-4 rounded-md bg-success-500 text-white font-bold disabled:opacity-50 hover:bg-success-700 inline-flex items-center justify-center gap-2"
        >
          <Check size={16} strokeWidth={2} />
          Approve & publish
        </button>
        <button
          type="button"
          onClick={() => setShowReject(true)}
          disabled={!!pending}
          className="h-11 px-4 rounded-md border border-danger-500 text-danger-700 font-bold disabled:opacity-50 hover:bg-danger-50 inline-flex items-center justify-center gap-2"
        >
          <X size={16} strokeWidth={2} />
          Reject…
        </button>
        {product.package_missing && (
          <div className="text-[12px] text-warning-700 bg-warning-50 rounded-md p-2 leading-snug">
            <b className="inline-flex items-center gap-1">
              <PackageX size={13} strokeWidth={2} /> No package size
            </b>
            <p className="mt-0.5">
              Every product needs its box size and weight before it can go live.{" "}
              <Link href={`/admin/products/${product.id}/edit`} className="font-bold underline">
                Add them
              </Link>{" "}
              or reject and ask the seller to.
            </p>
          </div>
        )}
        {error && <p className="text-[12px] font-semibold text-danger-700">{error}</p>}
        {product.approval_status === "rejected" && product.rejection_reason && (
          <p className="text-[12px] text-danger-700 bg-danger-50 rounded-md p-2 mt-1">
            <b>Previous reason:</b> {product.rejection_reason}
          </p>
        )}
      </div>

      <RejectionDialog
        open={showReject}
        title="Reject listing"
        description={`Tell ${product.seller?.business_name ?? "the seller"} what to fix before resubmitting.`}
        ctaLabel="Reject & notify seller"
        onClose={() => setShowReject(false)}
        onConfirm={reject}
      />
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] text-ink-500 uppercase tracking-wider font-bold">{label}</dt>
      <dd className="font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>{value}</dd>
    </div>
  );
}
