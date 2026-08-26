import { redirect } from "next/navigation";

// Friendly seller-branded URL — hands off to the shared login page, opened on
// the email-OTP tab by default (Google and password stay available as
// alternatives there). requireSeller() further downstream routes an existing
// seller to the dashboard, a pending/rejected applicant to their status page,
// or a non-applicant to /seller/apply.
export default function SellerLoginPage() {
  redirect("/login?method=otp&next=/seller/dashboard");
}
