import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

// POST /auth/signout[?next=/path] — clears the Supabase session and returns
// home, or to `next` when it is a same-site path.
export async function POST(req: Request) {
  const sb = await supabaseServer();
  await sb.auth.signOut();
  const next = new URL(req.url).searchParams.get("next");
  const dest = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  return NextResponse.redirect(new URL(dest, req.url), { status: 303 });
}
