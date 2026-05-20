import type { Metadata } from "next";
import { StaticPage, Section, List } from "@/components/StaticPage";

export const metadata: Metadata = {
  title: "Careers",
  description: "Build the future of electronics commerce in India with Tweekart."
};

export default function CareersPage() {
  return (
    <StaticPage
      eyebrow="Company"
      title="Careers at Tweekart"
      intro="We're a small team building the marketplace we wish existed — pragmatic, fast, and obsessed with trust."
    >
      <Section id="culture" title="How we work">
        <List
          items={[
            "Ship small, ship often — real users over perfect plans.",
            "Own the outcome, not just the task.",
            "Write things down so decisions outlast the meeting.",
            "Treat money, data, and customers with care."
          ]}
        />
      </Section>

      <Section id="openings" title="Open roles">
        <div className="rounded-md border border-ink-200 bg-white p-6 text-center">
          <p className="text-[15px] font-semibold text-ink-900">No open roles right now</p>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-600">
            We&apos;re not actively hiring at the moment, but we&apos;re always glad to meet good people.
          </p>
        </div>
      </Section>

      <Section id="apply" title="Get in touch anyway">
        <p>
          If you think you&apos;d be a great fit, send your CV and a short note to{" "}
          <a href="mailto:careers@tweekart.com" className="text-orange-600 hover:underline">careers@tweekart.com</a>.
          Tell us what you&apos;d want to build here.
        </p>
      </Section>
    </StaticPage>
  );
}
