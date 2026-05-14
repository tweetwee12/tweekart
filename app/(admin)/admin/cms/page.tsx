import { listAllCmsSections, listBanners } from "@/features/admin/server";
import { CmsSectionManager } from "@/features/admin/components/CmsSectionManager";
import { BannerManager } from "@/features/admin/components/BannerManager";

export const dynamic = "force-dynamic";

export default async function AdminCmsPage() {
  const [homeSections, banners] = await Promise.all([listAllCmsSections("home"), listBanners()]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">CMS</h1>
        <p className="text-sm text-ink-600 mt-1">
          Homepage section order, visibility, and banner library. Reordering and toggling are audit-logged.
        </p>
      </header>
      <CmsSectionManager
        surface="home"
        initial={homeSections as Parameters<typeof CmsSectionManager>[0]["initial"]}
      />
      <BannerManager initial={banners as Parameters<typeof BannerManager>[0]["initial"]} />
    </div>
  );
}
