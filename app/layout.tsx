import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Tweekart — Refurbished electronics, certified", template: "%s · Tweekart" },
  description:
    "India's marketplace for new and refurbished electronics. Tested, certified, delivered."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
