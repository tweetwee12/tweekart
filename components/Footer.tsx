import Link from "next/link";

const COLS = [
  { h: "Shop", links: ["All products", "Refurbished", "Flash sale", "New arrivals", "Brands"] },
  { h: "B2B", links: ["Bulk pricing", "MOQ products", "Become a buyer", "Request quote"] },
  { h: "Sell", links: ["Become a seller", "Seller dashboard", "Commission", "Logistics"] },
  { h: "Help", links: ["Contact", "Returns", "Shipping", "Buyer protection", "Track order"] },
  { h: "Company", links: ["About", "Careers", "Press", "Blog"] }
];

export function Footer() {
  return (
    <footer className="bg-navy-800 text-white/80 mt-16">
      <div className="max-w-[1280px] mx-auto px-6 pt-14 pb-8">
        <div className="grid grid-cols-[1.4fr_repeat(5,1fr)] gap-8">
          <div>
            <Link href="/" className="font-display font-extrabold text-xl text-white">
              <span className="text-orange-400">tweek</span>art
            </Link>
            <p className="text-sm leading-relaxed text-white/60 mt-4 max-w-[280px]">
              India&apos;s marketplace for new and refurbished electronics. B2C, B2B, and agent-led sales — all on one platform.
            </p>
          </div>
          {COLS.map(c => (
            <div key={c.h}>
              <h4 className="text-white font-display text-[13px] font-extrabold uppercase tracking-wider mb-3.5">
                {c.h}
              </h4>
              <ul className="space-y-2">
                {c.links.map(l => (
                  <li key={l}>
                    <a className="text-[13px] text-white/70 hover:text-white cursor-pointer">{l}</a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-white/10 mt-10 pt-5 flex justify-between text-xs text-white/50">
          <span>© 2026 Tweekart. All rights reserved.</span>
          <span className="flex gap-4">
            <a>Privacy</a>
            <a>Terms</a>
            <span>GST · 29ABCDE1234F1Z5</span>
          </span>
        </div>
      </div>
    </footer>
  );
}
