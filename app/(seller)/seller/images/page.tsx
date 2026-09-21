import { Ban } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { BulkImageUpload } from "@/features/seller/components/BulkImageUpload";

export const dynamic = "force-dynamic";

// Standards buyers see enforced across the storefront. Kept in sync with the
// spirit of the product-image review guidance.
const NOT_ALLOWED: { label: string; hint: string }[] = [
  { label: "Watermark image", hint: "No logos, stamps or site names overlaid" },
  { label: "Fake branded / first copy", hint: "No counterfeit or replica goods" },
  { label: "Image with a price", hint: "Price printed on the photo is not allowed" },
  { label: "Pixelated image", hint: "Must be sharp, not low-resolution" },
  { label: "Inverted image", hint: "Product must face the right way up" },
  { label: "Blurry or unclear image", hint: "Keep it in focus and well lit" },
  { label: "Incomplete image", hint: "Show the whole product, not cropped" },
  { label: "Stretched or shrunk image", hint: "Keep the real aspect ratio" },
  { label: "Image with props", hint: "Only the product on a clean background" },
  { label: "Image with text", hint: "No promo text, offers or captions" }
];

export default async function SellerImagesPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Image upload</h1>
        <p className="text-sm text-ink-600 mt-1">
          Upload product photos in bulk, then copy their links to use when you create or edit listings.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 items-start">
        <BulkImageUpload suspended={auth.suspended} />

        {/* Not-allowed guidance */}
        {/* top-20 clears the panel's sticky 64px top bar. */}
        <aside className="bg-white border border-ink-200 rounded-xl p-5 lg:sticky lg:top-20">
          <div className="flex items-center gap-2 mb-3">
            <Ban size={18} strokeWidth={2} className="text-danger-600" />
            <h2 className="font-display font-extrabold text-base">Image types not allowed</h2>
          </div>
          <ul className="space-y-3">
            {NOT_ALLOWED.map(item => (
              <li key={item.label} className="flex items-start gap-2.5">
                <Ban size={15} strokeWidth={2} className="text-danger-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-[13px] font-semibold text-ink-800">{item.label}</div>
                  <div className="text-[12px] text-ink-500">{item.hint}</div>
                </div>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
