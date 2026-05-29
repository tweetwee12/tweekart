import type { Metadata } from "next";
import { Headphones, Briefcase, Store, Newspaper, MapPin } from "lucide-react";
import { StaticPage } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "Contact us",
  description: "Reach the Tweekart team — support, B2B, sellers, and press."
};

const CHANNELS = [
  {
    icon: Headphones,
    title: "Customer support",
    body: "Orders, returns, refunds, and anything about your account.",
    email: "support@tweekart.com"
  },
  {
    icon: Briefcase,
    title: "B2B & bulk orders",
    body: "Wholesale pricing, credit terms, and large orders.",
    email: "b2b@tweekart.com"
  },
  {
    icon: Store,
    title: "Sell on Tweekart",
    body: "Become a seller, onboarding, payouts, and catalogue help.",
    email: "sellers@tweekart.com"
  },
  {
    icon: Newspaper,
    title: "Press & media",
    body: "Media enquiries, interviews, and brand assets.",
    email: "press@tweekart.com"
  }
];

export default function ContactPage() {
  return (
    <StaticPage
      eyebrow="Help"
      title="Contact us"
      wide
      intro="We're email-first so every request is tracked and answered. Pick the right inbox below and we'll get back within one business day."
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {CHANNELS.map(({ icon: Icon, title, body, email }) => (
          <div
            key={email}
            className="rounded-md border border-ink-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
          >
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-pill bg-orange-50 text-orange-600">
              <Icon size={20} strokeWidth={1.75} />
            </div>
            <h2 className="font-display text-base font-bold text-ink-900">{title}</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-600">{body}</p>
            <a
              href={`mailto:${email}`}
              className="mt-3 inline-block text-[13px] font-semibold text-orange-600 hover:underline"
            >
              {email} →
            </a>
          </div>
        ))}
      </div>

      <div className="mt-2 flex items-start gap-2.5 rounded-md border border-ink-200 bg-white p-5 text-ink-700">
        <MapPin size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink-500" />
        <div className="text-[13px] leading-relaxed">
          <p className="font-display font-bold text-ink-900">Registered office</p>
          <p className="mt-1">Tweekart, Bengaluru, Karnataka, India</p>
        </div>
      </div>
    </StaticPage>
  );
}
