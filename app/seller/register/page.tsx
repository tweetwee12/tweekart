import { redirect } from "next/navigation";
import { isSellerEmailSignupAllowed } from "@/features/seller/signup-settings";

export const dynamic = "force-dynamic";

// Friendly seller-branded URL — hands off to the shared login page in signup
// mode (email + password + confirm, then an OTP popup verifies the email —
// no method tabs in signup mode), landing on the seller application form
// once the account exists. While the admin has seller email signup switched
// off (migration 100), `signup=google` makes that page offer Google only.
export default async function SellerRegisterPage() {
  const googleOnly = !(await isSellerEmailSignupAllowed());
  redirect(`/login?mode=signup&next=/seller/apply${googleOnly ? "&signup=google" : ""}`);
}
