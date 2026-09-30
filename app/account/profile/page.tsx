import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserId } from "@/features/cart/server";
import { listVerifiedPhones } from "@/features/checkout/phone";
import { displayNameOf } from "@/lib/display-name";
import { ProfileSecurity } from "@/features/account/components/ProfileSecurity";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const userId = await getAuthUserId();
  if (!userId) return null;
  const sb = await supabaseServer();
  const [{ data: { user } }, phones] = await Promise.all([sb.auth.getUser(), listVerifiedPhones(userId).catch(() => new Set<string>())]);
  const meta = (user?.user_metadata ?? {}) as { full_name?: string };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Profile & security</h1>
        <p className="text-sm text-ink-600 mt-1">Hi, {displayNameOf(user, "there")}.</p>
      </header>

      <ProfileSecurity name={meta.full_name ?? ""} email={user?.email ?? ""} />

      <section className="bg-white border border-ink-200 rounded-xl p-5 space-y-2">
        <h2 className="font-display font-extrabold text-base">Verified phone numbers</h2>
        {phones.size === 0 ? (
          <p className="text-sm text-ink-600">None yet. A phone number is verified with a one-time code the first time you use it at checkout.</p>
        ) : (
          <>
            <ul className="text-sm font-mono space-y-1">
              {[...phones].map(p => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p className="text-[12px] text-ink-500">
              To use a new number, add it to an address and verify it with the code at checkout. Saved addresses are
              managed under <Link href="/account/addresses" className="font-semibold text-orange-600">Addresses</Link> —
              editing one never changes an order already placed.
            </p>
          </>
        )}
      </section>

      <p className="text-[13px] text-ink-500">
        Want to leave Tweekart?{" "}
        <Link href="/account/delete" className="font-semibold text-danger-700 hover:underline">Delete your account</Link>
      </p>
    </div>
  );
}
