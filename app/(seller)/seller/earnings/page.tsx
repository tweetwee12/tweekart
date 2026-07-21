import { redirect } from "next/navigation";

// Earnings was folded into the redesigned Payments page. Keep this route as a
// permanent redirect so old bookmarks and links still resolve.
export default function SellerEarningsPage() {
  redirect("/seller/payments");
}
