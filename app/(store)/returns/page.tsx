import type { Metadata } from "next";
import Link from "next/link";
import { StaticPage, Section, List } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "Returns & refunds",
  description: "How to return an item and get a refund on Tweekart."
};

export default function ReturnsPage() {
  return (
    <StaticPage
      eyebrow="Help"
      title="Returns & refunds"
      intro="Changed your mind or received a faulty item? Here's how returns work on Tweekart."
    >
      <Section id="window" title="Return window">
        <p>
          Every product page shows that item&apos;s own terms before you buy:{" "}
          <span className="font-semibold text-ink-900">returnable</span> (refund or replacement),{" "}
          <span className="font-semibold text-ink-900">replacement only</span>, or{" "}
          <span className="font-semibold text-ink-900">not returnable</span>, and the window — usually 7 days
          from delivery, up to 30 for some items. An item that arrives damaged, defective or different from what
          you ordered can always be returned, whatever its terms.
        </p>
      </Section>

      <Section id="condition" title="Condition for return">
        <List
          items={[
            "The item is unused and in its original condition.",
            "All original accessories, manuals, and packaging are included.",
            "The invoice or order ID is available for verification.",
            "For refurbished items, any seal or sticker the seller applied is intact."
          ]}
        />
      </Section>

      <Section id="how" title="How to start a return">
        <p>
          Go to{" "}
          <Link href="/account/orders" className="text-orange-600 hover:underline">your orders</Link>,
          open the order, and choose <span className="font-semibold text-ink-900">Return</span>. Tell us
          what&apos;s wrong and what you&apos;d like us to do. We&apos;ll arrange a pickup or share a drop-off option.
          Return pickup is free for you — the seller pays the courier, whatever the reason for the return.
        </p>
      </Section>

      <Section id="refunds" title="Refunds">
        <p>
          Once we receive and inspect the item, your refund is issued to the original payment method.
          Online payments are typically refunded within 5&ndash;7 business days. Cash-on-delivery
          orders are refunded as money to the UPI ID you give when you request the return &mdash; never as
          store credit. Every refund, with its reference and expected date, is shown on your order page.
        </p>
      </Section>

      <Section id="replacements" title="Replacements">
        <p>
          For a defective or wrong item, you can request a replacement instead of a refund where stock
          is available. If we can&apos;t replace it, we&apos;ll refund you in full, including delivery charges.
        </p>
      </Section>

      <Section id="help" title="Need help?">
        <p>
          Email{" "}
          <a href="mailto:support@tweekart.com" className="text-orange-600 hover:underline">support@tweekart.com</a>{" "}
          with your order ID and we&apos;ll sort it out.
        </p>
      </Section>
    </StaticPage>
  );
}
