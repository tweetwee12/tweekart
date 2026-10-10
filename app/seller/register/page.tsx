import { redirect } from "next/navigation";
import { isSellerRegistrationOpen } from "@/features/seller/signup-settings";

export const dynamic = "force-dynamic";

// Friendly seller-branded URL — hands off to the shared login page in signup
// mode (email + password + confirm, then an OTP popup verifies the email —
// no method tabs in signup mode), landing on the seller application form
// once the account exists. While the admin has new seller registration
// switched off (migration 100), it goes to /seller/apply, which says so,
// instead of having someone create an account they can't use to sell.
export default async function SellerRegisterPage() {
  if (!(await isSellerRegistrationOpen())) redirect("/seller/apply");
  redirect("/login?mode=signup&next=/seller/apply");
}
