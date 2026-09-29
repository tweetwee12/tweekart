import type { Metadata } from "next";
import Link from "next/link";
import { StaticPage, Section, List } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "Buyer protection",
  description: "How Tweekart protects every purchase you make."
};

export default function BuyerProtectionPage() {
  return (
    <StaticPage
      eyebrow="Help"
      title="Buyer protection"
      intro="Every order on Tweekart is backed by buyer protection, so you can shop with confidence."
    >
      <Section id="covered" title="What's covered">
        <List
          items={[
            "Items that never arrive within the promised delivery window.",
            "Items that arrive damaged, defective, or not as described.",
            "Wrong items or missing accessories.",
            "Refurbished items that don't match the condition described in the listing."
          ]}
        />
      </Section>

      <Section id="how" title="How it works">
        <p>
          If something&apos;s wrong, raise a return or report the issue from{" "}
          <Link href="/account/orders" className="text-orange-600 hover:underline">your orders</Link>{" "}
          within the return window. We hold the seller accountable and step in if it isn&apos;t resolved.
        </p>
      </Section>

      <Section id="refunds" title="Guaranteed refunds">
        <p>
          If we can&apos;t make it right with a replacement, you get a full refund to your original payment
          method — including delivery charges where the fault is ours or the seller&apos;s. See the{" "}
          <Link href="/returns" className="text-orange-600 hover:underline">returns policy</Link> for
          timelines.
        </p>
      </Section>

      <Section id="secure-payments" title="Secure payments">
        <p>
          Online payments are processed by our trusted payment partner over an encrypted connection.
          We never store your full card details.
        </p>
      </Section>

      <Section id="report" title="Report a problem">
        <p>
          Spotted a counterfeit or misleading listing? Email{" "}
          <a href="mailto:support@tweekart.com" className="text-orange-600 hover:underline">support@tweekart.com</a>{" "}
          and our team will investigate.
        </p>
      </Section>
    </StaticPage>
  );
}
