import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

// POST /auth/signout — clears the Supabase session and returns home.
export async function POST(req: Request) {
  const sb = await supabaseServer();
  await sb.auth.signOut();
  return NextResponse.redirect(new URL("/", req.url), { status: 303 });
}
