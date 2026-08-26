import { redirect } from "next/navigation";

// Friendly seller-branded URL — hands off to the shared login page in signup
// mode, opened on the email-OTP tab by default (Google and password stay
// available as alternatives there), landing on the seller application form
// once the account exists.
export default function SellerRegisterPage() {
  redirect("/login?method=otp&mode=signup&next=/seller/apply");
}
