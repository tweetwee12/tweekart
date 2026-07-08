import { redirect } from "next/navigation";

// The buyer dashboard was folded into the Account page (spend KPIs + awaiting
// verification now live there) when the B2B surface moved to a storefront look.
// Keep this route as a redirect so old links/bookmarks still resolve.
export default function B2BDashboardPage() {
  redirect("/b2b/account");
}
