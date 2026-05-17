import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import type { FooterPayload, FooterSocialPlatform } from "@/features/cms/types";

const SOCIAL_PLATFORMS: FooterSocialPlatform[] = ["instagram", "x", "youtube", "facebook", "linkedin"];

// Accept absolute URL OR a path starting with "/". Reject other schemes
// (notably javascript:) by requiring http(s) for absolute URLs.
function isValidHref(s: unknown): s is string {
  if (typeof s !== "string" || s.length === 0) return false;
  if (s.startsWith("/")) return true;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidUrl(s: unknown): s is string {
  if (typeof s !== "string" || s.length === 0) return false;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function isOptionalUrl(s: unknown): s is string | undefined {
  return s === undefined || s === null || s === "" || isValidUrl(s);
}

function normalizeFooter(input: unknown): FooterPayload | { error: string } {
  if (!input || typeof input !== "object") return { error: "payload_not_object" };
  const p = input as Record<string, unknown>;

  if (typeof p.tagline !== "string" || p.tagline.trim().length === 0 || p.tagline.length > 400) {
    return { error: "tagline_invalid" };
  }

  if (!Array.isArray(p.columns) || p.columns.length > 8) return { error: "columns_invalid" };
  const columns: FooterPayload["columns"] = [];
  for (const c of p.columns) {
    if (!c || typeof c !== "object") return { error: "column_invalid" };
    const col = c as Record<string, unknown>;
    if (typeof col.heading !== "string" || col.heading.length === 0 || col.heading.length > 60) {
      return { error: "column_heading_invalid" };
    }
    if (!Array.isArray(col.links) || col.links.length > 20) return { error: "links_invalid" };
    const links: FooterPayload["columns"][number]["links"] = [];
    for (const l of col.links) {
      if (!l || typeof l !== "object") return { error: "link_invalid" };
      const link = l as Record<string, unknown>;
      if (typeof link.label !== "string" || link.label.length === 0 || link.label.length > 60) {
        return { error: "link_label_invalid" };
      }
      if (!isValidHref(link.href)) return { error: "link_href_invalid" };
      links.push({ label: link.label, href: link.href as string });
    }
    columns.push({ heading: col.heading, links });
  }

  if (!Array.isArray(p.social) || p.social.length > 10) return { error: "social_invalid" };
  const social: FooterPayload["social"] = [];
  for (const s of p.social) {
    if (!s || typeof s !== "object") return { error: "social_item_invalid" };
    const item = s as Record<string, unknown>;
    if (!SOCIAL_PLATFORMS.includes(item.platform as FooterSocialPlatform)) {
      return { error: "social_platform_invalid" };
    }
    if (!isValidUrl(item.url)) return { error: "social_url_invalid" };
    social.push({ platform: item.platform as FooterSocialPlatform, url: item.url as string });
  }

  if (!Array.isArray(p.payment_icons) || p.payment_icons.length > 12) {
    return { error: "payment_icons_invalid" };
  }
  const paymentIcons: FooterPayload["payment_icons"] = [];
  for (const pi of p.payment_icons) {
    if (!pi || typeof pi !== "object") return { error: "payment_icon_invalid" };
    const item = pi as Record<string, unknown>;
    if (!isValidUrl(item.image_url)) return { error: "payment_icon_image_invalid" };
    if (typeof item.alt !== "string" || item.alt.length === 0 || item.alt.length > 60) {
      return { error: "payment_icon_alt_invalid" };
    }
    paymentIcons.push({ image_url: item.image_url as string, alt: item.alt });
  }

  if (!p.app_badges || typeof p.app_badges !== "object") return { error: "app_badges_invalid" };
  const ab = p.app_badges as Record<string, unknown>;
  if (
    !isOptionalUrl(ab.google_play_href) ||
    !isOptionalUrl(ab.google_play_image_url) ||
    !isOptionalUrl(ab.app_store_href) ||
    !isOptionalUrl(ab.app_store_image_url)
  ) {
    return { error: "app_badges_url_invalid" };
  }
  const app_badges: FooterPayload["app_badges"] = {
    google_play_href: (ab.google_play_href as string) || undefined,
    google_play_image_url: (ab.google_play_image_url as string) || undefined,
    app_store_href: (ab.app_store_href as string) || undefined,
    app_store_image_url: (ab.app_store_image_url as string) || undefined
  };

  if (!p.legal || typeof p.legal !== "object") return { error: "legal_invalid" };
  const lg = p.legal as Record<string, unknown>;
  if (typeof lg.copyright_text !== "string" || lg.copyright_text.length === 0 || lg.copyright_text.length > 120) {
    return { error: "copyright_invalid" };
  }
  if (typeof lg.gst_text !== "string" || lg.gst_text.length === 0 || lg.gst_text.length > 60) {
    return { error: "gst_invalid" };
  }
  if (!isValidHref(lg.privacy_href)) return { error: "privacy_href_invalid" };
  if (!isValidHref(lg.terms_href)) return { error: "terms_href_invalid" };

  return {
    tagline: p.tagline,
    columns,
    social,
    payment_icons: paymentIcons,
    app_badges,
    legal: {
      copyright_text: lg.copyright_text,
      privacy_href: lg.privacy_href as string,
      terms_href: lg.terms_href as string,
      gst_text: lg.gst_text
    }
  };
}

// PUT /api/admin/footer  { payload: FooterPayload }
// Upserts the singleton (surface='footer', kind='footer') row in cms_sections.
export async function PUT(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const result = normalizeFooter(body?.payload);
  if ("error" in result) {
    return NextResponse.json({ ok: false, reason: result.error }, { status: 400 });
  }
  const payload = result;

  const sb = await supabaseServer();
  const { data: existing } = await sb
    .from("cms_sections")
    .select("id, payload")
    .eq("surface", "footer")
    .eq("kind", "footer")
    .maybeSingle();

  let rowId: string | null = existing?.id ?? null;

  if (existing?.id) {
    const { error } = await sb
      .from("cms_sections")
      .update({ payload, updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });
  } else {
    const { data: inserted, error } = await sb
      .from("cms_sections")
      .insert({ surface: "footer", slot: "footer", kind: "footer", position: 0, active: true, payload })
      .select("id")
      .single();
    if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });
    rowId = inserted?.id ?? null;
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "cms_section",
    entity_id: rowId,
    action: "footer_update",
    payload: { before: existing?.payload ?? null, after: payload }
  });

  revalidatePath("/", "layout");

  return NextResponse.json({ ok: true });
}
