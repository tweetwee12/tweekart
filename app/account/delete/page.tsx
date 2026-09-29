import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DeleteAccountForm } from "@/features/account/components/DeleteAccountForm";
import { COMPANY } from "@/lib/company";

export const dynamic = "force-dynamic";

export default function DeleteAccountPage() {
  return (
    <div className="space-y-5 max-w-2xl">
      <Link href="/account" className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-600 hover:text-ink-900">
        <ArrowLeft size={14} strokeWidth={2} /> Back to account
      </Link>
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Delete your account</h1>
        <p className="text-sm text-ink-600 mt-1">This is permanent and cannot be undone.</p>
      </header>

      <section className="bg-white border border-ink-200 rounded-xl p-5 text-sm text-ink-700 leading-relaxed space-y-3">
        <div>
          <h2 className="font-semibold text-ink-900">What is deleted</h2>
          <ul className="list-disc pl-5 mt-1">
            <li>Your login — you will be signed out everywhere, including the Tweekart app</li>
            <li>Your saved addresses and phone numbers</li>
            <li>Your cart, wishlist and reviews</li>
            <li>Your notifications and notification settings</li>
          </ul>
        </div>
        <div>
          <h2 className="font-semibold text-ink-900">What we have to keep</h2>
          <p className="mt-1">
            Records of orders you placed — invoices, payments, delivery and returns — are kept for as long as Indian tax law
            requires (GST records are kept for at least 6 years). They are not used for anything else.
          </p>
        </div>
        <div>
          <h2 className="font-semibold text-ink-900">Before you delete</h2>
          <p className="mt-1">
            Orders still on their way and open returns have to finish first. Seller and business accounts are closed by{" "}
            <a className="font-semibold text-orange-600 hover:underline" href={`mailto:${COMPANY.supportEmail}`}>
              {COMPANY.supportEmail}
            </a>
            .
          </p>
        </div>
      </section>

      <DeleteAccountForm />
    </div>
  );
}
