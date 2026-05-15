import Link from "next/link";
import { listAdminUsers, USER_ROLES, USER_STATUSES, type UserRole, type UserStatus } from "@/features/admin/server";
import { UsersTable } from "@/features/admin/components/UsersTable";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage({
  searchParams
}: {
  searchParams: Promise<{ role?: string; status?: string; q?: string }>;
}) {
  const sp = await searchParams;
  const role = (USER_ROLES as readonly string[]).includes(sp.role ?? "") ? (sp.role as UserRole) : "all";
  const status = (USER_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as UserStatus) : "all";
  const q = (sp.q ?? "").trim();

  const users = await listAdminUsers({ role: role as UserRole | "all", status: status as UserStatus | "all", q });

  const roleTabs: Array<{ value: UserRole | "all"; label: string }> = [
    { value: "all", label: "All" },
    { value: "customer", label: "Customers" },
    { value: "seller", label: "Sellers" },
    { value: "b2b_buyer", label: "B2B buyers" },
    { value: "agent", label: "Agents" },
    { value: "admin", label: "Admins" }
  ];
  const statusTabs: Array<{ value: UserStatus | "all"; label: string }> = [
    { value: "all", label: "Any status" },
    { value: "active", label: "Active" },
    { value: "suspended", label: "Suspended" },
    { value: "pending", label: "Pending" }
  ];

  const qs = (next: Partial<{ role: string; status: string; q: string }>) => {
    const u = new URLSearchParams();
    const r = next.role ?? role;
    const s = next.status ?? status;
    const term = next.q ?? q;
    if (r && r !== "all") u.set("role", r);
    if (s && s !== "all") u.set("status", s);
    if (term) u.set("q", term);
    const out = u.toString();
    return out ? `?${out}` : "";
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Users</h1>
        <p className="text-sm text-ink-600 mt-1">
          Search every account. Change role or suspend. Every change is audit-logged.
        </p>
      </header>

      <form className="flex gap-2 items-center" action="/admin/users">
        {role !== "all" && <input type="hidden" name="role" value={role} />}
        {status !== "all" && <input type="hidden" name="status" value={status} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search by email or user id…"
          className="h-10 px-3 rounded-md border border-ink-200 text-sm flex-1 max-w-md focus:border-orange-500 outline-none"
        />
        <button
          type="submit"
          className="h-10 px-4 rounded-md bg-navy-800 text-white text-[13px] font-bold hover:bg-navy-700"
        >
          Search
        </button>
        {q && (
          <Link href={`/admin/users${qs({ q: "" })}`} className="text-[13px] font-semibold text-ink-600 hover:text-ink-900">
            Clear
          </Link>
        )}
      </form>

      <nav className="flex flex-wrap gap-1 border-b border-ink-200">
        {roleTabs.map(t => {
          const active = role === t.value;
          return (
            <Link
              key={t.value}
              href={`/admin/users${qs({ role: t.value })}`}
              className={`px-4 py-2 text-[13px] font-bold border-b-2 -mb-px ${
                active ? "border-orange-500 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-700"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-wrap gap-1.5">
        {statusTabs.map(t => {
          const active = status === t.value;
          return (
            <Link
              key={t.value}
              href={`/admin/users${qs({ status: t.value })}`}
              className={`px-3 h-7 inline-flex items-center rounded-pill text-[12px] font-bold ${
                active ? "bg-navy-800 text-white" : "bg-white border border-ink-200 text-ink-700 hover:bg-ink-100"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </div>

      <UsersTable users={users} />
    </div>
  );
}
