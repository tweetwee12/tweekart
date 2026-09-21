import type { Metadata } from "next";
import Link from "next/link";
import { StaticPage, Section, List } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "Shipping & delivery",
  description: "Delivery timelines, charges, and tracking on Tweekart."
};

export default function ShippingPage() {
  return (
    <StaticPage
      eyebrow="Help"
      title="Shipping & delivery"
      intro="We deliver across India. Here's what to expect after you place an order."
    >
      <Section id="timelines" title="Delivery timelines">
        <List
          items={[
            "Metro cities — typically 2–4 business days.",
            "Other serviceable pincodes — typically 4–7 business days.",
            "Refurbished items may take 1–2 extra days for certification and dispatch."
          ]}
        />
        <p>
          Check delivery time for your area using the pincode checker on any{" "}
          <Link href="/products" className="text-orange-600 hover:underline">product page</Link>.
        </p>
      </Section>

      <Section id="charges" title="Delivery charges">
        <p>
          Tweekart is a marketplace, so items from different sellers ship separately, each from its
          seller&apos;s own location. Each parcel is charged at the courier&apos;s rate for its weight,
          size and route to your address, and the total is shown at checkout before you pay. Cash on
          delivery can add to the courier&apos;s charge. Items marked &ldquo;Free delivery&rdquo; ship at the
          seller&apos;s cost.
        </p>
      </Section>

      <Section id="tracking" title="Tracking your order">
        <p>
          You&apos;ll get status updates as each parcel moves through{" "}
          <span className="font-semibold text-ink-900">Placed → Confirmed → Packed → Shipped → Delivered</span>,
          with the courier and tracking number once it is booked. An order with items from several
          sellers arrives in several parcels, which may come on different days. Track them any time
          from <Link href="/account/orders" className="text-orange-600 hover:underline">your orders</Link>.
        </p>
      </Section>

      <Section id="cod" title="Cash on delivery">
        <p>
          COD is available on eligible orders and pincodes. Keep the exact amount ready; our delivery
          partner may not carry change.
        </p>
      </Section>

      <Section id="b2b" title="Bulk & B2B orders">
        <p>
          Large and B2B orders are scheduled with the buyer after the order is confirmed. See the{" "}
          <Link href="/b2b" className="text-orange-600 hover:underline">B2B portal</Link> for details.
        </p>
      </Section>
    </StaticPage>
  );
}
