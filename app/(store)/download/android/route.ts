import { NextResponse } from "next/server";
import { ANDROID_APP } from "@/lib/app-download";

// GET /download/android — the stable download link for the current Android
// APK (lib/app-download.ts), wherever the file lives in R2.
export function GET() {
  const base = process.env.R2_PUBLIC_BASE_URL;
  if (!base) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 503 });
  return NextResponse.redirect(`${base.replace(/\/$/, "")}/${ANDROID_APP.apkKey}`, 302);
}
