import { ImageSearchAdmin } from "@/features/image-search/components/ImageSearchAdmin";

export const dynamic = "force-dynamic";

export default function AdminImageSearchPage() {
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Search by photo</h1>
        <p className="text-sm text-ink-600 mt-1">
          Catalogue image index for search by photo. New and changed product photos are queued automatically and indexed
          daily, or now with the button below. Customers&apos; search photos are never stored.
        </p>
      </header>
      <ImageSearchAdmin />
    </div>
  );
}
