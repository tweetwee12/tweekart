import type { Metadata } from "next";
import Link from "next/link";
import { MapPin, Phone, Mail, MessageCircle, Facebook } from "lucide-react";
import { StaticPage, Section } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "About",
  description: "Tweekart is India's online shopping platform — get all your favorite products in one place."
};

// Contact channels shown in the "Reach us" section. tel/mailto open natively;
// WhatsApp and Facebook open in a new tab.
const CONTACTS = [
  { icon: Phone, label: "Call us", value: "+91 76799 75531", href: "tel:+917679975531", external: false },
  { icon: MessageCircle, label: "WhatsApp", value: "Chat with us", href: "https://wa.me/917679975531", external: true },
  { icon: Mail, label: "Email", value: "support@tweekart.com", href: "mailto:support@tweekart.com", external: false },
  { icon: Facebook, label: "Facebook", value: "facebook.com/tweekart", href: "https://www.facebook.com/people/tweekart/61590356850871/", external: true }
];

const ROLES = [
  { name: "Customers", body: "Browse and buy all kinds of products — new or refurbished — pay by card or cash on delivery." },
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
      intro="Tweekart is India's online shopping platform — built on three promises: speed, trust, and price."
    >
      <Section id="story" title="Why we exist">
        <p>
          Good products shouldn&apos;t cost a fortune, and shopping online shouldn&apos;t mean risky. Tweekart
          brings mobiles, electronics, appliances, home, fashion, and everyday essentials onto one
          platform where every listing is verified, every price is honest, and every order is protected.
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
          <span className="font-semibold text-ink-900">Trust first.</span> Sellers reviewed before they can list, tracked delivery,
          and buyer protection on every order.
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
          <Link href="/sell" className="text-orange-600 hover:underline">seller</Link>, apply
          for a <Link href="/b2b/apply" className="text-orange-600 hover:underline">B2B account</Link>,
          or see open <Link href="/careers" className="text-orange-600 hover:underline">careers</Link>.
        </p>
      </Section>

      <Section id="contact" title="Reach us">
        <p>
          Questions about an order, a bulk enquiry, or just want to say hello? We&apos;re on every
          channel below.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {CONTACTS.map(({ icon: Icon, label, value, href, external }) => (
            <a
              key={label}
              href={href}
              {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className="flex items-start gap-3 rounded-md border border-ink-200 bg-white p-4 transition-shadow hover:shadow-md"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-orange-50 text-orange-600">
                <Icon size={18} strokeWidth={1.75} />
              </span>
              <span className="min-w-0">
                <span className="block font-display text-sm font-bold text-ink-900">{label}</span>
                <span className="mt-0.5 block break-words text-[13px] text-ink-600">{value}</span>
              </span>
            </a>
          ))}
        </div>

        <div className="flex items-start gap-2.5 rounded-md border border-ink-200 bg-white p-4 text-ink-700">
          <MapPin size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink-500" />
          <div className="text-[13px] leading-relaxed">
            <p className="font-display font-bold text-ink-900">Visit us</p>
            <p className="mt-1">Tweet, Ground, 473/1C, Ashoknagar Kalyangarh, North 24 Parganas, West Bengal 743222</p>
          </div>
        </div>
      </Section>
    </StaticPage>
  );
}
