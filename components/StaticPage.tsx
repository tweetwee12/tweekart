import Link from "next/link";
import { AlertTriangle } from "lucide-react";

// Shared shell for static / informational pages (Privacy, Terms, About, …).
// Rendered inside the (store) route group so it inherits TopNav + Footer.
// Tokens only — matches the Tweekart design system (navy/orange, Mulish display).

export function StaticPage({
  eyebrow,
  title,
  intro,
  updated,
  draft = false,
  wide = false,
  children
}: {
  eyebrow?: string;
  title: string;
  intro?: React.ReactNode;
  updated?: string;
  draft?: boolean;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-[var(--bg-page)]">
      <div className={`mx-auto px-4 md:px-6 py-12 md:py-16 ${wide ? "max-w-[1100px]" : "max-w-[760px]"}`}>
        <nav className="flex items-center gap-1.5 text-xs text-ink-500 mb-6">
          <Link href="/" className="hover:text-orange-600">Home</Link>
          <span className="text-ink-400">/</span>
          <span className="text-ink-700">{title}</span>
        </nav>

        {eyebrow && (
          <p className="text-[11px] font-ui font-semibold uppercase tracking-wider text-orange-600 mb-2">
            {eyebrow}
          </p>
        )}
        <h1 className="font-display font-extrabold text-3xl md:text-4xl tracking-tight text-ink-900">
          {title}
        </h1>

        {updated && <p className="text-xs text-ink-500 mt-3">Last updated {updated}</p>}

        {draft && (
          <div className="mt-5 flex items-start gap-2.5 rounded-md border border-warning-500/30 bg-warning-50 px-4 py-3 text-warning-700">
            <AlertTriangle size={18} strokeWidth={1.75} className="shrink-0 mt-0.5" />
            <p className="text-[13px] leading-relaxed">
              <span className="font-semibold">Draft template.</span> This page is a starting point
              only — have it reviewed by qualified legal counsel before relying on it or publishing
              it as binding.
            </p>
          </div>
        )}

        {intro && (
          <p className="text-[15px] text-ink-600 mt-5 leading-relaxed max-w-[640px]">{intro}</p>
        )}

        <div className="mt-10 space-y-9">{children}</div>
      </div>
    </div>
  );
}

// A titled prose section. Pass a stable `id` to make it deep-linkable.
export function Section({
  id,
  title,
  children
}: {
  id?: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 space-y-3">
      <h2 className="font-display font-bold text-lg text-ink-900">{title}</h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-ink-700">{children}</div>
    </section>
  );
}

// Bulleted list with quiet markers, matching the design system's muted ink.
export function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-ink-400">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}
