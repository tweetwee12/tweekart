import { redirect } from "next/navigation";

// Friendly seller-branded URL — hands off to the shared login page in signup
// mode (email + password + confirm, then an OTP popup verifies the email —
// no method tabs in signup mode), landing on the seller application form
// once the account exists.
export default function SellerRegisterPage() {
  redirect("/login?mode=signup&next=/seller/apply");
}
