import { requireAdmin } from "@/features/admin/auth";
import { getSellerGstRegister, summariseSellerRegister } from "@/features/admin/server/gstSellers";
import { PageHeader } from "@/components/panel/PageHeader";
import { Card, GstTabs } from "@/features/admin/components/gst/GstUi";
import { SellerGstRegisterTable } from "@/features/admin/components/gst/SellerGstRegisterTable";

export const dynamic = "force-dynamic";

/**
 * Seller GST register: every seller's GSTIN, register status, type, enrolment
 * number and supply scope, worst problems first. Reads the lookup cache only;
 * checking is the admin's press.
 */
export default async function SellerGstPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return null;
  const [{ f }, rows] = await Promise.all([searchParams, getSellerGstRegister()]);
  const s = summariseSellerRegister(rows);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="GST"
        title="Seller GST"
        description="Every seller's GSTIN as the GST register last saw it, whether they are regular, composition or unregistered, and where they may sell to."
      />
      <GstTabs current="/admin/gst/sellers" />

      <section className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        {[
          ["Active sellers", s.sellers],
          ["Regular", s.regular],
          ["Composition", s.composition],
          ["No GSTIN", s.unregistered],
          ["Not checked", s.unchecked],
          ["Register problems", s.inactive],
          ["No enrolment no.", s.noEnrolment]
        ].map(([l, v]) => (
          <div key={String(l)} className="bg-white border border-ink-200 rounded-xl p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{l}</div>
            <div className="font-display font-extrabold text-xl text-navy-800 tabular-nums">{v}</div>
          </div>
        ))}
      </section>

      <Card>
        <SellerGstRegisterTable rows={rows} initialFilter={f ?? "all"} />
      </Card>

      <p className="text-[12px] text-ink-500">
        A register answer is a public lookup, not proof the seller owns the GSTIN. Composition sellers and sellers with
        no GSTIN can only sell within their own state (Notifications 36/2023 and 37/2023); checkout already enforces that
        for every seller this page marks &ldquo;Own state only&rdquo;. A GSTIN nobody has checked counts as regular until
        it is checked.
      </p>
    </div>
  );
}
