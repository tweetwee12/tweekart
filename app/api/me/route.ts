import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export async function GET() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ isAuth: false, role: null, b2b_verified: false });

  const { data: profile } = await sb
    .from("user_profiles")
    .select("role, status, b2b_verified")
    .eq("user_id", user.id)
    .maybeSingle();

  return NextResponse.json({
    isAuth: true,
    role: profile?.role ?? "customer",
    status: profile?.status ?? "active",
    b2b_verified: !!profile?.b2b_verified,
    email: user.email ?? null
  });
}
