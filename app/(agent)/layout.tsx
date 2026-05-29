import { redirect } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";
import { requireAgent } from "@/features/agent/auth";
import { AgentSidebar } from "@/features/agent/components/AgentSidebar";

export default async function AgentLayout({ children }: { children: React.ReactNode }) {
  const auth = await requireAgent();
  if (!auth.ok) {
    if (auth.reason === "unauthenticated") redirect("/login?next=/agent/dashboard");
    if (auth.reason === "not_agent") redirect("/account");
    if (auth.reason === "suspended") redirect("/account/suspended");
  }
  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="min-h-screen bg-[var(--bg-page)]">
        <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-6 grid grid-cols-1 md:grid-cols-[240px_1fr] gap-6 items-start">
          <AgentSidebar />
          <div>{children}</div>
        </div>
      </main>
      <Footer />
    </CartProvider>
  );
}
