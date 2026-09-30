import type { Metadata } from "next";
import Link from "next/link";
import { StaticPage, Section, List } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How Tweekart collects, uses, and protects your personal data."
};

export default function PrivacyPage() {
  return (
    <StaticPage
      eyebrow="Legal"
      title="Privacy policy"
      updated="20 May 2026"
      draft
      intro="This policy explains what personal data Tweekart collects when you browse, buy, or sell on our platform, how we use it, and the choices you have."
    >
      <Section id="what-we-collect" title="1. What we collect">
        <p>We collect the information you give us and the information we observe when you use Tweekart:</p>
        <List
          items={[
            "Account details — name, email, phone number, and password.",
            "Order and delivery details — shipping addresses, items purchased, and order history.",
            "Payment data — handled by our payment partner (Razorpay); we store only the transaction reference and status, never your full card details.",
            "Business details for B2B buyers and sellers — GST number, bank account, and KYC documents.",
            "Usage data — device, browser, IP address, and pages viewed, used to keep the service secure and working."
          ]}
        />
      </Section>

      <Section id="how-we-use-it" title="2. How we use it">
        <List
          items={[
            "To process orders, payments, returns, and refunds.",
            "To provide seller payouts and agent commission ledgers.",
            "To verify business accounts and prevent fraud.",
            "To send transactional messages — order confirmations, receipts, and status updates.",
            "To improve the storefront and respond to support requests."
          ]}
        />
        <p className="mt-3">
          <b>Personalised recommendations.</b> We order the products on the home page using what you viewed, searched,
          added to your cart or wishlist, and bought on Tweekart, plus the categories and price range you shop in. If you
          are not signed in, this activity stays on your device and is not saved on our servers. You can turn this off or
          clear your history at any time on{" "}
          <Link href="/recommendations" className="text-orange-600 hover:underline">Why these products?</Link>
        </p>
      </Section>

      <Section id="sharing" title="3. When we share data">
        <p>
          We do not sell your personal data. We share it only with parties needed to run Tweekart:
          payment processors, logistics partners for delivery, and sellers (limited to what they
          need to fulfil your order). We may disclose data where required by law.
        </p>
      </Section>

      <Section id="retention" title="4. How long we keep it">
        <p>
          We keep order, tax, and financial records for as long as the law requires (typically up to
          eight years for GST and accounting). Other data is retained only while your account is
          active or as needed to provide the service.
        </p>
      </Section>

      <Section id="your-rights" title="5. Your rights">
        <p>
          You can access, correct, or delete your account data from your{" "}
          <Link href="/account" className="text-orange-600 hover:underline">account settings</Link>,
          or by writing to us. Deleting your account does not remove records we are legally required
          to retain.
        </p>
      </Section>

      <Section id="security" title="6. Security">
        <p>
          We use industry-standard safeguards — encrypted transport, scoped database access, and
          row-level security — to protect your data. No system is perfectly secure, so we also rely
          on you to keep your password confidential.
        </p>
      </Section>

      <Section id="contact" title="7. Contact us">
        <p>
          Questions about this policy? Email{" "}
          <a href="mailto:privacy@tweekart.com" className="text-orange-600 hover:underline">privacy@tweekart.com</a>{" "}
          or visit our <Link href="/contact" className="text-orange-600 hover:underline">contact page</Link>.
        </p>
      </Section>
    </StaticPage>
  );
}
