import { redirect } from "next/navigation";

// Friendly seller-branded URL — hands off to the shared login page in signup
// mode (Google, password, or email OTP), landing on the seller application
// form once the account exists.
export default function SellerRegisterPage() {
  redirect("/login?mode=signup&next=/seller/apply");
}
