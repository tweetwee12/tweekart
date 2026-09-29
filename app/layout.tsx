import "./globals.css";
import type { Metadata, Viewport } from "next";
import { GoogleAnalytics } from "@next/third-parties/google";
import { PageTracker } from "@/features/analytics/PageTracker";
import { MobileTabBar } from "@/components/MobileTabBar";
import { SITE_URL, SITE_NAME } from "@/lib/seo";

// GA4 measurement ID (e.g. "G-XXXXXXXXXX"). Set in Vercel env; analytics is
// inert when unset, so local/preview builds don't pollute production data.
const GA_ID = process.env.NEXT_PUBLIC_GA_ID;

// Google Search Console site-verification token. Set in Vercel env; renders the
// <meta name="google-site-verification"> tag only when present.
const GOOGLE_SITE_VERIFICATION = process.env.GOOGLE_SITE_VERIFICATION;

const DESCRIPTION =
  "India's online shopping platform — get all your favorite products in one place: mobiles, electronics, appliances, home, fashion, groceries and more. Easy returns, tracked delivery, and cash on delivery on eligible orders.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Tweekart — Online Shopping Platform For You And Your Family", template: "%s · Tweekart" },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  alternates: { canonical: "/" },
  ...(GOOGLE_SITE_VERIFICATION ? { verification: { google: GOOGLE_SITE_VERIFICATION } } : {}),
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 }
  },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_IN",
    url: SITE_URL,
    title: "Tweekart — Online Shopping Platform For You And Your Family",
    description: DESCRIPTION
  },
  twitter: { card: "summary_large_image", title: "Tweekart — Online Shopping Platform For You And Your Family", description: DESCRIPTION },
  appleWebApp: { capable: true, statusBarStyle: "default", title: SITE_NAME },
  icons: { apple: "/icons/apple-touch-icon.png" }
};

export const viewport: Viewport = {
  themeColor: "#0E2131",
  viewportFit: "cover"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <MobileTabBar />
        <PageTracker />
      </body>
      {GA_ID ? <GoogleAnalytics gaId={GA_ID} /> : null}
    </html>
  );
}
