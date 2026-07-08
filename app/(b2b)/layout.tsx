import { redirect } from "next/navigation";
import { B2BTopNav } from "@/components/B2BTopNav";
import { Footer } from "@/components/Footer";
import { requireB2BUser } from "@/features/b2b/auth";

export default async function B2BLayout({ children }: { children: React.ReactNode }) {
  const auth = await requireB2BUser();
  if (!auth.ok) {
    if (auth.reason === "unauthenticated") redirect("/login?next=/b2b");
    if (auth.reason === "not_b2b_role") redirect("/b2b/apply");
    if (auth.reason === "not_verified") redirect("/b2b/pending-verification");
    if (auth.reason === "suspended") redirect("/account/suspended");
  }
  return (
    <>
      <B2BTopNav />
      <main className="min-h-screen bg-[var(--bg-page)]">{children}</main>
      <Footer />
    </>
  );
}
