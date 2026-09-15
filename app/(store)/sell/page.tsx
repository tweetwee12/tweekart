import type { Metadata } from "next";
import Link from "next/link";
import {
  ShoppingBag,
  Building2,
  LayoutDashboard,
  Wallet,
  FileText,
  Package,
  ShieldCheck,
  Headset,
  ClipboardList,
  BadgeCheck,
  Tags,
  ArrowRight
} from "lucide-react";

export const metadata: Metadata = {
  title: "Sell on Tweekart",
  description:
    "Sell new and refurbished electronics to retail shoppers and bulk B2B buyers on Tweekart — one dashboard, GST-ready invoicing, and payouts to your bank account."
};

const AUDIENCES = [
  {
    icon: ShoppingBag,
    tag: "B2C",
    title: "Sell to retail shoppers",
    body: "List phones, laptops, and audio for individual buyers browsing the Tweekart storefront.",
    points: [
      "Storefront placement across search, category, and home pages",
      "Cash on delivery and online payments handled for you",
      "Reviews and wishlists that build repeat buyers"
    ]
  },
  {
    icon: Building2,
    tag: "B2B",
    title: "Sell to bulk business buyers",
    body: "Open the same catalogue to wholesale buyers ordering in quantity, on your terms.",
    points: [
      "Tiered wholesale pricing and minimum order quantities",
      "Settlement by bank transfer with GST invoicing",
      "A dedicated business storefront, no separate listing"
    ]
  }
];

const BENEFITS = [
  { icon: LayoutDashboard, title: "One seller dashboard", body: "Manage listings, stock, and orders for both channels in one place." },
  { icon: Wallet, title: "Payouts to your bank", body: "Track earnings and pending payouts against every order you fulfil." },
  { icon: FileText, title: "GST-ready invoicing", body: "Tax-inclusive pricing with invoices generated automatically." },
  { icon: Package, title: "Inventory & order tools", body: "Update stock and pack orders through statuses buyers can track." },
  { icon: ShieldCheck, title: "Verified marketplace", body: "Every seller is reviewed, so buyers shop with confidence." },
  { icon: Headset, title: "Support when you need it", body: "Reach us by phone, email, or WhatsApp for anything that comes up." }
];

const STEPS = [
  { icon: ClipboardList, title: "Apply", body: "Tell us about the business — GSTIN, pickup address, and what you plan to sell." },
  { icon: BadgeCheck, title: "Get verified", body: "We review applications in 2–3 business days." },
  { icon: Tags, title: "List products", body: "Set pricing and stock, and choose B2C, B2B, or both for each listing." },
  { icon: Wallet, title: "Get paid", body: "Fulfil orders and receive payouts straight to your bank account." }
];

export default function SellPage() {
  return (
    <div className="bg-[var(--bg-page)]">
      {/* Hero */}
      <section className="bg-navy-800 text-white">
        <div className="max-w-[1100px] mx-auto px-4 md:px-6 py-16 md:py-20 text-center">
          <p className="text-[12px] font-bold uppercase tracking-[0.14em] text-orange-500">
            Sell on Tweekart
          </p>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl md:text-[44px] leading-[1.12] tracking-[-0.02em] mt-4 max-w-[820px] mx-auto">
            One storefront. Retail shoppers and bulk buyers, both.
          </h1>
          <p className="text-[15px] md:text-base text-white/70 leading-relaxed mt-5 max-w-[560px] mx-auto">
            List once and reach individual customers and wholesale buyers from a single dashboard —
            with GST-ready invoicing, order tracking, and payouts to your bank account.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/seller/apply"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-12 px-7 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 active:scale-[0.99] transition-[background-color,transform] duration-150"
            >
              Start selling <ArrowRight size={17} strokeWidth={2} />
            </Link>
            <Link
              href="/login?next=/seller/dashboard"
              className="w-full sm:w-auto inline-flex items-center justify-center h-12 px-7 rounded-md border border-white/25 text-white font-semibold hover:bg-white/10 active:scale-[0.99] transition-[background-color,transform] duration-150"
            >
              Login
            </Link>
          </div>
          <p className="text-[12.5px] text-white/45 mt-4">
            Already applied? Log in to check your status or open your dashboard.
          </p>
        </div>
      </section>

      {/* Audiences */}
      <section className="max-w-[1100px] mx-auto px-4 md:px-6 py-14 md:py-16">
        <div className="text-center max-w-[560px] mx-auto">
          <h2 className="font-display font-extrabold text-2xl md:text-3xl tracking-tight text-ink-900">
            Built for how you do business
          </h2>
          <p className="text-[15px] text-ink-600 mt-3 leading-relaxed">
            Whether you sell one at a time or by the pallet, Tweekart carries both from the same listing.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-9">
          {AUDIENCES.map(({ icon: Icon, tag, title, body, points }) => (
            <div key={title} className="rounded-xl border border-ink-200 bg-white p-6 md:p-7">
              <span className="inline-flex items-center gap-1.5 rounded-pill bg-orange-50 text-orange-700 text-[11px] font-bold uppercase tracking-wide px-2.5 py-1">
                <Icon size={13} strokeWidth={2} /> {tag}
              </span>
              <h3 className="font-display font-bold text-xl text-ink-900 mt-3.5">{title}</h3>
              <p className="text-sm text-ink-600 mt-1.5 leading-relaxed">{body}</p>
              <ul className="mt-4 space-y-2.5">
                {points.map((p) => (
                  <li key={p} className="flex items-start gap-2.5 text-[13.5px] text-ink-700 leading-relaxed">
                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-orange-500 shrink-0" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* What you get */}
      <section className="bg-white border-y border-ink-200">
        <div className="max-w-[1100px] mx-auto px-4 md:px-6 py-14 md:py-16">
          <div className="text-center max-w-[560px] mx-auto">
            <h2 className="font-display font-extrabold text-2xl md:text-3xl tracking-tight text-ink-900">
              What you get
            </h2>
            <p className="text-[15px] text-ink-600 mt-3 leading-relaxed">
              Everything to run a storefront, without building the storefront.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-9">
            {BENEFITS.map(({ icon: Icon, title, body }) => (
              <div key={title} className="rounded-lg border border-ink-200 p-5">
                <span className="grid place-items-center w-10 h-10 rounded-md bg-orange-50 text-orange-600">
                  <Icon size={19} strokeWidth={1.75} />
                </span>
                <h3 className="font-display font-bold text-[15px] text-ink-900 mt-3.5">{title}</h3>
                <p className="text-[13.5px] text-ink-600 mt-1 leading-relaxed">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="max-w-[1100px] mx-auto px-4 md:px-6 py-14 md:py-16">
        <div className="text-center max-w-[560px] mx-auto">
          <h2 className="font-display font-extrabold text-2xl md:text-3xl tracking-tight text-ink-900">
            How it works
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mt-9">
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <div key={title} className="relative rounded-lg border border-ink-200 bg-white p-5">
              <span className="absolute -top-3 -left-3 grid place-items-center w-7 h-7 rounded-full bg-navy-800 text-white text-[12px] font-bold">
                {i + 1}
              </span>
              <span className="grid place-items-center w-10 h-10 rounded-md bg-orange-50 text-orange-600">
                <Icon size={19} strokeWidth={1.75} />
              </span>
              <h3 className="font-display font-bold text-[15px] text-ink-900 mt-3.5">{title}</h3>
              <p className="text-[13.5px] text-ink-600 mt-1 leading-relaxed">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="bg-navy-800 text-white">
        <div className="max-w-[820px] mx-auto px-4 md:px-6 py-14 md:py-16 text-center">
          <h2 className="font-display font-extrabold text-2xl md:text-[32px] tracking-tight">
            Ready to put your inventory in front of buyers?
          </h2>
          <p className="text-[15px] text-white/70 mt-3 leading-relaxed max-w-[480px] mx-auto">
            Applications are reviewed in 2–3 business days. No listing fees to apply.
          </p>
          <p className="text-[12.5px] text-white/45 mt-4">
            Selling on Tweekart is governed by the{" "}
            <Link href="/seller-policy" className="text-white/80 underline hover:text-white">
              seller policy &amp; agreement
            </Link>
            .
          </p>
          <div className="mt-7 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/seller/apply"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-12 px-7 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600 active:scale-[0.99] transition-[background-color,transform] duration-150"
            >
              Start selling <ArrowRight size={17} strokeWidth={2} />
            </Link>
            <Link
              href="/login?next=/seller/dashboard"
              className="w-full sm:w-auto inline-flex items-center justify-center h-12 px-7 rounded-md border border-white/25 text-white font-semibold hover:bg-white/10 active:scale-[0.99] transition-[background-color,transform] duration-150"
            >
              Login
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
