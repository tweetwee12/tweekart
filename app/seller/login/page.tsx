import { redirect } from "next/navigation";

// Friendly seller-branded URL — hands off to the shared login page (Google,
// password, or email OTP). requireSeller() further downstream routes an
// existing seller to the dashboard, a pending/rejected applicant to their
// status page, or a non-applicant to /seller/apply.
export default function SellerLoginPage() {
  redirect("/login?next=/seller/dashboard");
}
