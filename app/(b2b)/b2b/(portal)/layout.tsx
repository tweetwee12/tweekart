import { B2BSidebar } from "@/features/b2b/components/B2BSidebar";

// Nested portal layout — the parent (b2b) layout already enforces requireB2BUser
// and supplies TopNav, Footer, CartProvider. We just add the sidebar so the
// checkout step machine (which lives outside this group) keeps its narrow layout.
export default function B2BPortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-6 grid grid-cols-1 md:grid-cols-[240px_1fr] gap-6 items-start">
      <B2BSidebar />
      <div>{children}</div>
    </div>
  );
}
