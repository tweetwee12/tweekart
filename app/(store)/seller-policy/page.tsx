import type { Metadata } from "next";
import Link from "next/link";
import { StaticPage, Section, List } from "@/components/StaticPage";
import { SELLER_AGREEMENT_UPDATED } from "@/lib/policies";

export const metadata: Metadata = {
  title: "Seller policy & agreement",
  description:
    "The agreement between Tweekart and its sellers — listing rules, commission, payouts, returns, performance standards, and termination."
};

// Headline numbers pulled from the live platform rules so the agreement and the
// product cannot drift: commission is per-category (categories.commission_pct,
// migration 044), payouts gate on RETURN_WINDOW_DAYS (lib/policies.ts) and
// seller_payable_amount (migration 002), pricing is GST-inclusive (lib/pricing.ts).
const AT_A_GLANCE: { term: string; value: string }[] = [
  { term: "Application review", value: "2–3 business days" },
  { term: "Commission", value: "Set per category, 12% standard" },
  { term: "Commission is fixed", value: "At the moment the order is placed" },
  { term: "Payout released", value: "7 days after delivery, if no return is open" },
  { term: "Buyer return window", value: "Set per listing — 7 to 30 days from delivery (7 by default)" },
  { term: "Pricing", value: "GST-inclusive — the listed price is what the buyer pays" },
  { term: "Channels", value: "B2C, B2B, or both — per listing" },
  { term: "Settlement", value: "Bank transfer to your registered account, with UTR" }
];

function AtAGlance() {
  return (
    <div className="rounded-xl border border-ink-200 bg-white p-5 md:p-6">
      <h2 className="font-display font-bold text-lg text-ink-900">At a glance</h2>
      <p className="text-[13.5px] text-ink-600 mt-1 leading-relaxed">
        A summary for convenience. The numbered clauses below are what actually binds us.
      </p>
      <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
        {AT_A_GLANCE.map(({ term, value }) => (
          <div key={term}>
            <dt className="text-[11px] font-ui font-semibold uppercase tracking-wider text-ink-500">
              {term}
            </dt>
            <dd className="text-[14px] text-ink-900 mt-1 leading-snug">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function SellerPolicyPage() {
  return (
    <StaticPage
      eyebrow="Legal"
      title="Seller policy & agreement"
      updated={SELLER_AGREEMENT_UPDATED}
      draft
      intro="This is the agreement between Tweekart and every business that sells on the platform — what we run, what you are responsible for, how money moves, and how either of us can end it."
    >
      <AtAGlance />

      <Section id="parties" title="1. Who this agreement is between">
        <p>
          This agreement is between Tweekart (&ldquo;Tweekart&rdquo;, &ldquo;we&rdquo;, &ldquo;the
          platform&rdquo;) and the business registered as a seller on the platform
          (&ldquo;you&rdquo;, &ldquo;the seller&rdquo;). It sits on top of our{" "}
          <Link href="/terms" className="text-orange-600 hover:underline">terms of service</Link> and{" "}
          <Link href="/privacy" className="text-orange-600 hover:underline">privacy policy</Link>. Where
          this agreement and the general terms differ on a seller matter, this agreement applies.
        </p>
        <p>
          Tweekart operates a marketplace. We provide the storefront, checkout, payment collection,
          order routing, and settlement. We do not own, inspect, or take title to your stock. For
          every order, <span className="font-semibold text-ink-900">you are the seller of record</span>{" "}
          and the contract for the goods is between you and the buyer.
        </p>
      </Section>

      <Section id="acceptance" title="2. Accepting this agreement">
        <p>
          You accept this agreement by ticking the acceptance box on the seller application form. We
          record the revision you accepted and the date you accepted it against your application, and
          you can ask us for that record at any time. If you are accepting on behalf of a company, you
          confirm you are authorised to bind it.
        </p>
        <p>
          Once accepted, this agreement stays in force for as long as you hold an active seller account
          or have an unsettled balance with us.
        </p>
      </Section>

      <Section id="onboarding" title="3. Becoming a seller">
        <List
          items={[
            "You apply with your business name, contact details, GSTIN, PAN, and a pickup address. The PAN must match the PAN embedded in the GSTIN you provide.",
            "We review applications in 2–3 business days and may ask for further documents before deciding.",
            "On approval you are issued a seller code and get access to the seller dashboard. Approval is at our discretion and is not a guarantee of sales.",
            "If an application is rejected we tell you why, and you may correct the issue and re-apply.",
            "Keep your KYC, bank, and pickup details current. We may pause listings or hold a settlement if they are stale or fail verification."
          ]}
        />
      </Section>

      <Section id="account" title="4. Your account">
        <p>
          You are responsible for everything done under your account, including by staff you give
          access to. Where you were onboarded through a Tweekart agent, that agent may hold
          edit-rights over your catalogue; those rights are granted by us and can be withdrawn by us
          or by you at any time. Do not share credentials, and tell us immediately if you suspect your
          account has been compromised.
        </p>
      </Section>

      <Section id="listings" title="5. Listings and catalogue">
        <List
          items={[
            "List only goods you legally own or are authorised to sell, that are genuine, and that are lawful to sell in India.",
            "Listings must be accurate — title, specifications, brand, images, and warranty must describe what you will actually ship.",
            "Condition must be declared honestly. A refurbished item must be listed as refurbished, with the grade and what was replaced or reconditioned.",
            "New catalogue entries and new offers are reviewed before they go live. We may reject, edit, or delist anything inaccurate, duplicated, misleading, unsafe, or non-compliant.",
            "Images and copy you upload must be yours to use. You grant Tweekart a non-exclusive, royalty-free licence to display and adapt them to market the listing across the storefront, app, and our marketing channels.",
            "HSN codes are set by Tweekart at the catalogue level and cannot be overridden per listing."
          ]}
        />
        <p>
          Prohibited: counterfeits, stolen or smuggled goods, tampered IMEI or serial numbers, recalled
          or unsafe products, and anything that infringes a third party&apos;s intellectual property.
          These are grounds for immediate removal and suspension.
        </p>
      </Section>

      <Section id="pricing" title="6. Pricing">
        <p>
          You set your own selling price and MRP. Prices on Tweekart are{" "}
          <span className="font-semibold text-ink-900">GST-inclusive</span>: the price shown is what
          the buyer pays, and the tax component is extracted from it for invoicing rather than added on
          top. MRP must be a genuine maximum retail price — inflating it to manufacture a discount is a
          breach of this agreement.
        </p>
        <List
          items={[
            "Each listing can be enabled for the B2C storefront, the B2B channel, or both.",
            "B2B pricing is set as quantity tiers with a minimum order quantity; the applicable tier price is locked when the buyer places the order.",
            "You must honour the price shown at the time the buyer ordered, including during a sale or campaign you opted into.",
            "Do not use pricing to route buyers off-platform, and do not add charges at delivery that were not shown at checkout."
          ]}
        />
      </Section>

      <Section id="fulfilment" title="7. Stock and fulfilment">
        <p>
          Keep stock counts accurate. Orders move through the fixed status vocabulary{" "}
          <span className="font-semibold text-ink-900">
            Placed → Confirmed → Packed → Shipped → Delivered
          </span>
          , and buyers see each step — update the order as it actually progresses rather than in a
          batch at the end.
        </p>
        <List
          items={[
            "Confirm and pack within the handling time shown on the listing, and hand over to the assigned logistics partner with the Tweekart label attached.",
            "Pack to survive transit. Damage caused by inadequate packaging is your cost, not the buyer's.",
            "Include a compliant tax invoice in every shipment.",
            "Seller-initiated cancellations because stock was not actually available count against your performance and may lead to listing suspension.",
            "B2B and bulk orders are scheduled with the buyer after the payment receipt is verified."
          ]}
        />
      </Section>

      <Section id="tax" title="8. Tax and invoicing">
        <p>
          You are responsible for your own tax compliance. You must hold a valid GST registration where
          the law requires one, raise a correct tax invoice for every order, and report and remit the
          tax collected. Tweekart reports and deducts amounts where it is required to as a marketplace
          operator, including TCS and TDS, and those deductions are reflected in your settlement
          statement.
        </p>
      </Section>

      <Section id="commission" title="9. Commission">
        <p>
          Tweekart charges a commission on the value of each item sold. The rate is{" "}
          <span className="font-semibold text-ink-900">set per category</span>, not per seller, so every
          seller in a category pays the same rate on that category. The standard rate is 12% unless the
          category states otherwise, and current rates are always visible in your seller dashboard.
        </p>
        <List
          items={[
            "The rate that applies to an order is the one in force at the moment the order is placed. Later rate changes never apply retrospectively.",
            "Commission is calculated on the line total of the item, and the net amount due to you is recorded on the order at the same time.",
            "Commission applies on both the B2C and B2B channels.",
            "We will give at least 15 days' notice before a category rate increases."
          ]}
        />
      </Section>

      <Section id="payouts" title="10. Payouts and settlement">
        <p>
          An order item becomes payable only once{" "}
          <span className="font-semibold text-ink-900">
            the order is delivered, the 7-day return window has passed, and no return is open on it
          </span>
          . A return that is raised and then rejected stops blocking the payout; a return that is
          accepted or refunded removes the item from your payable balance.
        </p>
        <List
          items={[
            "Payable amounts are grouped into settlement periods and paid by bank transfer to the account registered on your seller profile. Each payout carries a UTR you can see in the dashboard.",
            "A payout moves through Pending → Payable → Processing → Paid. A failed transfer is retried once your bank details are corrected.",
            "We may set off against your balance any refund, chargeback, penalty, or amount you owe us, and may hold a settlement while we investigate suspected fraud or a compliance failure.",
            "Raise a settlement dispute within 30 days of the payout date, quoting the order IDs concerned."
          ]}
        />
      </Section>

      <Section id="returns" title="11. Returns, replacements, and refunds">
        <p>
          Buyers can raise a return within the window you set on the listing{" "}
          (<span className="font-semibold text-ink-900">7 days</span> by default, up to 30) of delivery under our{" "}
          <Link href="/returns" className="text-orange-600 hover:underline">returns policy</Link>. You
          agree to honour that policy on every order, and to accept the returned item back at your
          pickup address.
        </p>
        <List
          items={[
            "Return shipping is yours on every return, whatever the reason — the buyer never pays the return courier.",
            "Where the item was defective, damaged in transit, wrongly described, or the wrong item was sent, the refund cost is yours as well.",
            "You choose each listing's return terms (returnable, replacement only, or not returnable, and the window) when you list it. Items that arrive damaged, defective or wrong can always be returned.",
            "Inspect returns promptly and raise a dispute within 48 hours of receipt if the item comes back used, incomplete, or substituted.",
            "If an item was already paid out and is later refunded, the amount is recovered from your next settlement.",
            "Manufacturer warranty on what you sell remains your obligation, or the brand's, for the period stated on the listing."
          ]}
        />
      </Section>

      <Section id="performance" title="12. Performance standards">
        <p>
          Your account is measured on dispatch time, cancellation rate, return rate for defects or wrong
          items, and buyer ratings. Persistent shortfalls lead to reduced visibility, then listing
          suspension, then account termination. We will tell you what is failing and give you a chance
          to fix it, except where the breach is serious enough to act on immediately.
        </p>
        <p>
          Never manipulate reviews or ratings — no incentivised reviews, no reviews written by you or
          anyone connected to you, and no pressuring a buyer into changing one.
        </p>
      </Section>

      <Section id="data" title="13. Buyer data and confidentiality">
        <p>
          Buyer details shared with you exist for one purpose: fulfilling that order. You may not use
          them for your own marketing, sell or share them, or contact the buyer about anything other
          than the order. You must handle them in line with applicable data protection law, including
          the Digital Personal Data Protection Act, 2023, and delete them once you no longer need them
          for fulfilment, tax, or legal reasons.
        </p>
      </Section>

      <Section id="compliance" title="14. Compliance and your warranties">
        <p>You confirm, for as long as you sell on Tweekart, that:</p>
        <List
          items={[
            "You are lawfully constituted, and hold every registration and licence your category requires.",
            "You have clear title to the goods you list, and they are genuine and lawfully imported or sourced.",
            "Your listings, labelling, and packaging meet applicable consumer, legal metrology, BIS, and e-waste requirements.",
            "You will not offer a bribe, incentive, or other inducement to any Tweekart employee, agent, or contractor."
          ]}
        />
      </Section>

      <Section id="liability" title="15. Indemnity and liability">
        <p>
          You will indemnify Tweekart against any claim, penalty, or loss arising from your products,
          your listings, your tax position, or your breach of this agreement — including a buyer or
          regulator claim about something you sold.
        </p>
        <p>
          Tweekart&apos;s total liability to you for any claim relating to an order is limited to the
          commission we retained on that order. We are not liable for lost profit or lost sales,
          including during downtime or a listing suspension. Nothing here limits a liability that
          cannot be excluded under Indian law.
        </p>
      </Section>

      <Section id="suspension" title="16. Suspension and termination">
        <List
          items={[
            "You may leave at any time by giving 30 days' notice, provided you fulfil orders already placed.",
            "We may suspend listings or terminate the account for breach of this agreement, counterfeit or unsafe goods, fraud, repeated fulfilment failure, or a legal requirement.",
            "We may suspend immediately, without notice, where buyers or the platform are at risk.",
            "On termination your listings come down, but you must still fulfil accepted orders and honour returns raised within the window.",
            "Amounts genuinely due to you are settled after the return window closes and after any set-off. Clauses on tax, data, indemnity, liability, and governing law survive termination."
          ]}
        />
      </Section>

      <Section id="changes" title="17. Changes to this agreement">
        <p>
          We may update this agreement. For a change that materially affects you — commission, payouts,
          or your obligations — we will give at least 15 days&apos; notice by email or in the seller
          dashboard. Continuing to list after the change takes effect means you accept it. If you do
          not, you may terminate under clause 16.
        </p>
      </Section>

      <Section id="law" title="18. Governing law and disputes">
        <p>
          This agreement is governed by the laws of India, and the courts of Bengaluru, Karnataka have
          exclusive jurisdiction. Before litigating, both sides will try in good faith to resolve the
          dispute through our seller support escalation for 30 days.
        </p>
      </Section>

      <Section id="contact" title="19. Contact">
        <p>
          Questions about this agreement? Email{" "}
          <a href="mailto:sellers@tweekart.com" className="text-orange-600 hover:underline">
            sellers@tweekart.com
          </a>{" "}
          or visit our{" "}
          <Link href="/contact" className="text-orange-600 hover:underline">contact page</Link>. Not a
          seller yet?{" "}
          <Link href="/sell" className="text-orange-600 hover:underline">Start here</Link>.
        </p>
      </Section>
    </StaticPage>
  );
}
