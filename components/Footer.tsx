import Link from "next/link";
import Image from "next/image";
import { Instagram, Youtube, Facebook, Linkedin, Smartphone } from "lucide-react";
import { getFooter } from "@/features/cms/queries";
import { PaymentMarks } from "@/components/PaymentMarks";
import type { FooterSocialPlatform } from "@/features/cms/types";

// Permissive type — lucide-react icons and the local XIcon don't share an
// exact prop signature, but every consumer here only passes size/strokeWidth.
type IconLike = React.ComponentType<{ size?: number; strokeWidth?: number }>;
const SOCIAL_ICON: Record<FooterSocialPlatform, IconLike> = {
  instagram: Instagram as unknown as IconLike,
  x: XIcon,
  youtube: Youtube as unknown as IconLike,
  facebook: Facebook as unknown as IconLike,
  linkedin: Linkedin as unknown as IconLike
};

const SOCIAL_LABEL: Record<FooterSocialPlatform, string> = {
  instagram: "Instagram",
  x: "X",
  youtube: "YouTube",
  facebook: "Facebook",
  linkedin: "LinkedIn"
};

function isInternalHref(href: string): boolean {
  return href.startsWith("/");
}

function FooterLink({ href, children }: { href: string; children: React.ReactNode }) {
  const cls = "text-[13px] text-white/70 hover:text-white";
  if (isInternalHref(href)) {
    return (
      <Link href={href} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
      {children}
    </a>
  );
}

// lucide-react has no first-party X (formerly Twitter) glyph at the time of
// writing — render a small inline SVG so the social row stays visually consistent.
function XIcon({ size = 16, strokeWidth = 1.75 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 4l16 16M20 4L4 20" />
    </svg>
  );
}

export async function Footer() {
  const footer = await getFooter();
  const colCount = footer.columns.length;
  const hasSocial = footer.social.length > 0;
  const hasPayments = footer.payment_icons.length > 0;
  const b = footer.app_badges;
  const hasGooglePlay = !!(b.google_play_href && b.google_play_image_url);
  const hasAppStore = !!(b.app_store_href && b.app_store_image_url);
  const hasBadges = hasGooglePlay || hasAppStore;

  return (
    <footer className="bg-navy-800 text-white/80 mt-16">
      <div className="max-w-[1280px] mx-auto px-4 md:px-6 pt-14 pb-8">
        <div
          className="grid gap-8 grid-cols-2 md:[grid-template-columns:var(--footer-cols)]"
          style={{ "--footer-cols": `1.4fr repeat(${colCount}, 1fr)` } as React.CSSProperties}
        >
          <div className="col-span-2 md:col-span-1">
            <Link href="/" className="inline-block" aria-label="Tweekart home">
              {/* Design system calls for the white lockup on dark backgrounds (see
                  Tweekart Design System/preview/brand-logos.html); no dedicated white
                  asset exists yet, so the brand PNG is inverted to white via filter. */}
              <Image
                src="/tweekart-logo.png"
                alt="Tweekart"
                width={934}
                height={190}
                className="h-8 w-auto brightness-0 invert"
              />
            </Link>
            <p className="text-sm leading-relaxed text-white/60 mt-4 max-w-[280px]">
              {footer.tagline}
            </p>
            {/* In code, not the CMS: the app download should not depend on a footer row existing. */}
            <Link
              href="/download"
              className="mt-5 inline-flex items-center gap-2 h-10 px-4 rounded-md border border-white/25 text-white text-sm font-semibold hover:bg-white/10 transition-colors"
            >
              <Smartphone size={16} strokeWidth={1.75} /> Get the Android app
            </Link>
          </div>
          {footer.columns.map((c, i) => (
            <div key={`${c.heading}-${i}`}>
              <h4 className="text-white font-display text-[13px] font-extrabold uppercase tracking-wider mb-3.5">
                {c.heading}
              </h4>
              <ul className="space-y-2">
                {c.links.map((l, j) => (
                  <li key={`${l.label}-${j}`}>
                    <FooterLink href={l.href}>{l.label}</FooterLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-10 pt-6 border-t border-white/10 flex flex-wrap items-center gap-x-10 gap-y-5">
            {hasSocial && (
              <ul className="flex items-center gap-4">
                {footer.social.map((s, i) => {
                  const Icon = SOCIAL_ICON[s.platform];
                  return (
                    <li key={`${s.platform}-${i}`}>
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={SOCIAL_LABEL[s.platform]}
                        className="text-white/70 hover:text-white inline-flex"
                      >
                        <Icon size={18} strokeWidth={1.75} />
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}

            <PaymentMarks />

            {hasPayments && (
              <ul className="flex items-center gap-3 flex-wrap">
                {footer.payment_icons.map((p, i) => (
                  <li key={`${p.alt}-${i}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={p.image_url}
                      alt={p.alt}
                      className="h-6 w-auto opacity-90"
                    />
                  </li>
                ))}
              </ul>
            )}

            {hasBadges && (
              <div className="flex items-center gap-3 ml-auto">
                {hasGooglePlay && (
                  <a href={b.google_play_href!} target="_blank" rel="noopener noreferrer" aria-label="Get it on Google Play">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={b.google_play_image_url!} alt="" className="h-10 w-auto" />
                  </a>
                )}
                {hasAppStore && (
                  <a href={b.app_store_href!} target="_blank" rel="noopener noreferrer" aria-label="Download on the App Store">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={b.app_store_image_url!} alt="" className="h-10 w-auto" />
                  </a>
                )}
              </div>
            )}
        </div>

        <div className="border-t border-white/10 mt-10 pt-5 flex justify-between text-xs text-white/50">
          <span>{footer.legal.copyright_text}</span>
          <span className="flex gap-4">
            <FooterLink href={footer.legal.privacy_href}>Privacy</FooterLink>
            <FooterLink href={footer.legal.terms_href}>Terms</FooterLink>
            {footer.legal.gst_text && <span>{footer.legal.gst_text}</span>}
          </span>
        </div>
      </div>
    </footer>
  );
}
