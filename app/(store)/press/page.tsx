import type { Metadata } from "next";
import { StaticPage, Section, List } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "Press",
  description: "Media enquiries and brand resources for Tweekart."
};

export default function PressPage() {
  return (
    <StaticPage
      eyebrow="Company"
      title="Press & media"
      intro="Writing about Tweekart? We're happy to help with facts, quotes, and brand assets."
    >
      <Section id="enquiries" title="Media enquiries">
        <p>
          For interviews, data, or comment, email{" "}
          <a href="mailto:press@tweekart.com" className="text-orange-600 hover:underline">press@tweekart.com</a>.
          We aim to respond within one business day.
        </p>
      </Section>

      <Section id="facts" title="Company facts">
        <List
          items={[
            "Tweekart is a marketplace for new and refurbished electronics in India.",
            "It serves customers, B2B buyers, sellers, and referral agents on one platform.",
            "Every order is backed by buyer protection.",
            "Headquartered in Ashoknagar Kalyangarh, North 24 Parganas, West Bengal."
          ]}
        />
      </Section>

      <Section id="brand" title="Brand assets">
        <p>
          Logos and brand guidelines are available on request. Please use the official lockups
          without recolouring or distortion. Email{" "}
          <a href="mailto:press@tweekart.com" className="text-orange-600 hover:underline">press@tweekart.com</a>{" "}
          for the press kit.
        </p>
      </Section>
    </StaticPage>
  );
}
