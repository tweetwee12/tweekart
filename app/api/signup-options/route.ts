import { NextResponse } from "next/server";
import { isEmailSignupAllowed } from "@/features/seller/signup-settings";

export const dynamic = "force-dynamic";

// GET /api/signup-options — public. Whether the "Create your account" page
// offers email + password, or Google only (the admin switch, migration 100).
export async function GET() {
  return NextResponse.json({ email_signup: await isEmailSignupAllowed() });
}
