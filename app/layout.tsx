import "./globals.css";
import type { Metadata } from "next";
import { SITE_URL, SITE_NAME } from "@/lib/seo";

const DESCRIPTION =
  "India's marketplace for new and refurbished electronics — laptops, phones, and audio. Tested, certified, warrantied, with easy returns and cash on delivery.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Tweekart — Refurbished electronics, certified", template: "%s · Tweekart" },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  alternates: { canonical: "/" },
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
    title: "Tweekart — Refurbished electronics, certified",
    description: DESCRIPTION
  },
  twitter: { card: "summary_large_image", title: "Tweekart — Refurbished electronics, certified", description: DESCRIPTION }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
