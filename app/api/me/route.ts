import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getAuthUserIdFromRequest } from "@/features/cart/server";

export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ isAuth: false, role: null, b2b_verified: false });

  const sb = supabaseAdmin();
  const [{ data: profile }, { data: userRes }] = await Promise.all([
    sb.from("user_profiles").select("role, status, b2b_verified").eq("user_id", userId).maybeSingle(),
    sb.auth.admin.getUserById(userId)
  ]);

  return NextResponse.json({
    isAuth: true,
    role: profile?.role ?? "customer",
    status: profile?.status ?? "active",
    b2b_verified: !!profile?.b2b_verified,
    email: userRes?.user?.email ?? null
  });
}
