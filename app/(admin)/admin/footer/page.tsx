import { getFooter } from "@/features/cms/queries";
import { listBanners } from "@/features/admin/server";
import { FooterEditor } from "@/features/admin/components/FooterEditor";

export const dynamic = "force-dynamic";

export default async function AdminFooterPage() {
  const [footer, banners] = await Promise.all([getFooter(), listBanners()]);

  const bannerLite = (banners ?? []).map(b => ({
    id: b.id as string,
    image_url: b.image_url as string,
    title: (b.title as string | null) ?? null,
    placement: (b.placement as string) ?? ""
  }));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Footer</h1>
        <p className="text-sm text-ink-600 mt-1">
          Edit the site footer — tagline, link columns, social icons, payment icons, app-store badges, and the legal row. Saving publishes immediately.
        </p>
      </header>
      <FooterEditor initial={footer} banners={bannerLite} />
    </div>
  );
}
