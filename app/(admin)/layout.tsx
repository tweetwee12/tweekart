import { redirect } from "next/navigation";
import { requireAdmin } from "@/features/admin/auth";
import { AdminPanel } from "@/features/admin/components/AdminPanel";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const auth = await requireAdmin();
  if (!auth.ok) {
    if (auth.reason === "unauthenticated") redirect("/login?next=/admin");
    redirect("/");
  }
  // AdminPanel owns the page chrome, including the <main> landmark.
  return <AdminPanel user={{ name: auth.displayName, role: "Administrator" }}>{children}</AdminPanel>;
}
