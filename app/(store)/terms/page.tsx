import type { Metadata } from "next";
import Link from "next/link";
import { StaticPage, Section, List } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "Terms of service",
  description: "The terms that govern your use of the Tweekart marketplace."
};

export default function TermsPage() {
  return (
    <StaticPage
      eyebrow="Legal"
      title="Terms of service"
      updated="20 May 2026"
      draft
      intro="These terms govern your use of Tweekart. By creating an account or placing an order, you agree to them."
    >
      <Section id="who-we-are" title="1. Who we are">
        <p>
          Tweekart is an online marketplace for new and refurbished electronics, connecting
          customers, B2B buyers, sellers, and agents on one platform. We provide the platform; sellers
          are responsible for the products they list.
        </p>
      </Section>

      <Section id="accounts" title="2. Your account">
        <List
          items={[
            "You must provide accurate information and keep your password secure.",
            "You are responsible for activity that happens under your account.",
            "Business accounts (B2B and seller) require valid GST and KYC verification.",
            "We may suspend accounts that breach these terms or applicable law."
          ]}
        />
      </Section>

      <Section id="orders-pricing" title="3. Orders and pricing">
        <p>
          Prices are shown in Indian Rupees (₹) and are inclusive of applicable taxes unless stated
          otherwise. An order is a binding offer once payment is authorised or a cash-on-delivery
          order is confirmed. We may decline or cancel an order in cases of pricing errors, suspected
          fraud, or stock unavailability, and will refund any amount already paid.
        </p>
      </Section>

      <Section id="payments" title="4. Payments">
        <p>
          Payments are processed by our payment partner. B2B orders may be settled by bank transfer
          and are confirmed only after we verify the receipt. Seller payouts and agent commissions are
          governed by the schedules shown in their respective dashboards.
        </p>
      </Section>

      <Section id="returns" title="5. Returns and refunds">
        <p>
          Returns are handled per our{" "}
          <Link href="/returns" className="text-orange-600 hover:underline">returns policy</Link>.
          Refunds are issued to the original payment method once a returned item is received and
          inspected.
        </p>
      </Section>

      <Section id="seller-terms" title="6. Seller obligations">
        <List
          items={[
            "List products accurately, including condition for refurbished items.",
            "Hold valid GST and provide tax invoices where required.",
            "Ship within the committed handling time and honour the catalogue price.",
            "Tweekart deducts the agreed commission before remitting payouts."
          ]}
        />
        <p>
          Sellers are additionally bound by the{" "}
          <Link href="/seller-policy" className="text-orange-600 hover:underline">
            seller policy &amp; agreement
          </Link>
          , which governs listings, commission, payouts, and termination in full.
        </p>
      </Section>

      <Section id="prohibited" title="7. Acceptable use">
        <p>
          You may not use Tweekart to post unlawful, infringing, or misleading content, to scrape the
          platform, or to interfere with its operation. We reserve the right to remove content and
          restrict access for violations.
        </p>
      </Section>

      <Section id="liability" title="8. Liability">
        <p>
          Tweekart is provided on an &ldquo;as is&rdquo; basis. To the extent permitted by law, our
          liability for any claim relating to an order is limited to the amount you paid for that
          order. Nothing in these terms limits liability that cannot be excluded under Indian law.
        </p>
      </Section>

      <Section id="governing-law" title="9. Governing law">
        <p>
          These terms are governed by the laws of India, and the courts of Bengaluru, Karnataka have
          exclusive jurisdiction over any dispute.
        </p>
      </Section>

      <Section id="contact" title="10. Contact">
        <p>
          Questions? Email{" "}
          <a href="mailto:support@tweekart.com" className="text-orange-600 hover:underline">support@tweekart.com</a>{" "}
          or visit our <Link href="/contact" className="text-orange-600 hover:underline">contact page</Link>.
        </p>
      </Section>
    </StaticPage>
  );
}
