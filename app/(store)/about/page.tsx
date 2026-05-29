import type { Metadata } from "next";
import Link from "next/link";
import { StaticPage, Section } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "About",
  description: "Tweekart is India's marketplace for new and refurbished electronics."
};

const ROLES = [
  { name: "Customers", body: "Browse and buy new or certified-refurbished electronics, pay by card or cash on delivery." },
  { name: "B2B buyers", body: "Order in bulk with MOQ and tier pricing, settle by bank transfer." },
  { name: "Sellers", body: "List products, manage inventory, and track payouts in one dashboard." },
  { name: "Agents", body: "Refer B2B buyers and earn commission as they order." },
  { name: "Admins", body: "Approvals, finance, content, and audit — keeping the marketplace honest." }
];

export default function AboutPage() {
  return (
    <StaticPage
      eyebrow="Company"
      title="About Tweekart"
      intro="Tweekart is India's marketplace for new and refurbished electronics — built on three promises: speed, trust, and price."
    >
      <Section id="story" title="Why we exist">
        <p>
          Good electronics shouldn&apos;t cost a fortune, and refurbished shouldn&apos;t mean risky. Tweekart
          brings new and certified-refurbished phones, laptops, and audio onto one platform where
          every listing is verified, every price is honest, and every order is protected.
        </p>
        <p>
          We&apos;re a hybrid marketplace: retail customers, bulk B2B buyers, independent sellers, and
          referral agents all share the same trusted catalogue and checkout.
        </p>
      </Section>

      <Section id="roles" title="One platform, five roles">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {ROLES.map((r) => (
            <div key={r.name} className="rounded-md border border-ink-200 bg-white p-4">
              <h3 className="font-display text-sm font-bold text-ink-900">{r.name}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-600">{r.body}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section id="values" title="What we stand for">
        <p>
          <span className="font-semibold text-ink-900">Trust first.</span> Verified sellers, certified
          refurbishment, and buyer protection on every order.
        </p>
        <p>
          <span className="font-semibold text-ink-900">Honest pricing.</span> Clear, tax-inclusive
          prices with no surprises at checkout.
        </p>
        <p>
          <span className="font-semibold text-ink-900">Built for India.</span> Pincode-aware delivery,
          cash on delivery, and GST-ready invoices.
        </p>
      </Section>

      <Section id="join" title="Work with us">
        <p>
          Want to sell, partner, or join the team? Become a{" "}
          <Link href="/seller/apply" className="text-orange-600 hover:underline">seller</Link>, apply
          for a <Link href="/b2b/apply" className="text-orange-600 hover:underline">B2B account</Link>,
          or see open <Link href="/careers" className="text-orange-600 hover:underline">careers</Link>.
        </p>
      </Section>
    </StaticPage>
  );
}
