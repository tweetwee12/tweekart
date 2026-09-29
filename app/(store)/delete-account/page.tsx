import type { Metadata } from "next";
import Link from "next/link";
import { COMPANY } from "@/lib/company";

// Public and static (no cookies, so the storefront stays cached). This is the
// "delete account" URL given to Google Play: it has to explain the steps and
// what is kept, and be reachable without signing in.

export const metadata: Metadata = {
  title: "Delete your Tweekart account",
  description: "How to delete your Tweekart account and what happens to your data."
};

export default function DeleteAccountInfoPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 text-ink-700 leading-relaxed">
      <h1 className="font-display font-extrabold text-3xl tracking-tight text-ink-900">Delete your Tweekart account</h1>
      <p className="mt-2">You can delete your account yourself at any time, from the app or the website.</p>

      <h2 className="font-display font-extrabold text-lg text-ink-900 mt-8">In the Tweekart app</h2>
      <ol className="list-decimal pl-5 mt-2 space-y-1">
        <li>Open the <b>Account</b> tab.</li>
        <li>Tap <b>Delete account</b> at the bottom.</li>
        <li>Type <b>DELETE</b> and confirm.</li>
      </ol>

      <h2 className="font-display font-extrabold text-lg text-ink-900 mt-8">On the website</h2>
      <ol className="list-decimal pl-5 mt-2 space-y-1">
        <li>
          Sign in and go to{" "}
          <Link href="/account/delete" className="font-semibold text-orange-600 hover:underline">
            Account → Delete your account
          </Link>
          .
        </li>
        <li>Type <b>DELETE</b> and press <b>Delete my account</b>.</li>
      </ol>
      <p className="mt-3">
        Can&apos;t sign in? Email{" "}
        <a className="font-semibold text-orange-600 hover:underline" href={`mailto:${COMPANY.supportEmail}?subject=Delete%20my%20account`}>
          {COMPANY.supportEmail}
        </a>{" "}
        from the email address on your account and we will delete it within 7 days.
      </p>

      <h2 className="font-display font-extrabold text-lg text-ink-900 mt-8">What is deleted</h2>
      <ul className="list-disc pl-5 mt-2 space-y-1">
        <li>Your login and profile</li>
        <li>Saved addresses and phone numbers</li>
        <li>Cart, wishlist and product reviews</li>
        <li>Notifications, notification settings and app push tokens</li>
      </ul>
      <p className="mt-2">This happens straight away and cannot be undone.</p>

      <h2 className="font-display font-extrabold text-lg text-ink-900 mt-8">What is kept, and for how long</h2>
      <p className="mt-2">
        Records of orders you placed — invoices, payment, delivery and return details — are kept because Indian tax law
        requires it (GST records must be kept for at least 6 years from the end of the financial year). They are used only
        for tax, accounting and dispute purposes, and deleted when that period ends.
      </p>
      <p className="mt-2">
        Orders still on their way and open returns must finish before an account can be deleted. Seller and business
        accounts are closed through support.
      </p>

      <p className="mt-8 text-sm text-ink-500">
        See also our{" "}
        <Link href="/privacy" className="font-semibold text-orange-600 hover:underline">
          privacy policy
        </Link>
        .
      </p>
    </div>
  );
}
