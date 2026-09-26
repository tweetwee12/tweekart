import "server-only";
import crypto from "node:crypto";
import { sendPushToUser } from "@/lib/push";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { placeholdersIn } from "./push-templates";

/**
 * Admin push campaigns — coupons, flash sales, offers (Admin → App push).
 * Sent to everyone who has the app (a registered device) and has not turned
 * offers off (notification_prefs.offers, migration 079). Each lands in the
 * notification centre's Offers tab too.
 *
 * Every campaign is a push_campaigns row (migration 082), sent now or at
 * send_at, optionally as an A/B test:
 *   split  — everyone gets A or B, half and half
 *   winner — a test group gets A or B; after winner_after_hours the variant
 *            with the higher open rate goes to everyone else
 * processDueCampaigns() does the sending; the pg_cron job in 082 calls it
 * through /api/cron/push-campaigns when something is due. A customer never
 * gets the same campaign twice, so a run that dies mid-send just resumes.
 */

export type Campaign = {
  title: string;
  body: string;
  /** App route a tap opens: a website path, e.g. /category/sarees or /products?q=diwali. */
  route: string;
  imageUrl?: string;
};

export type VariantKey = "A" | "B";
export type AbMode = "none" | "split" | "winner";
export type CampaignStatus = "scheduled" | "sending" | "testing" | "sent" | "cancelled" | "failed";

export type CampaignPlan = {
  variants: Array<Campaign & { key: VariantKey }>;
  abMode: AbMode;
  testPercent: number | null;
  winnerAfterHours: number | null;
  sendAt: Date;
  audience: "all" | "test";
};

/** As stored in push_campaigns.variants. */
type StoredVariant = { key: VariantKey; title: string; body: string; route: string; image_url: string | null };

export type CampaignRow = {
  id: string;
  status: CampaignStatus;
  phase: "initial" | "winner";
  audience: "all" | "test";
  variants: StoredVariant[];
  ab_mode: AbMode;
  test_percent: number | null;
  winner_after_hours: number | null;
  winner_variant: VariantKey | null;
  send_at: string;
  winner_send_at: string | null;
  created_by: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  attempts: number;
  sent_count: number;
  last_error: string | null;
};

const MAX_ATTEMPTS = 3;
const MAX_AHEAD_DAYS = 30;

export function validateCampaign(input: Record<string, unknown>): { ok: true; value: Campaign } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const title = String(input.title ?? "").trim();
  const body = String(input.body ?? "").trim();
  const route = String(input.route ?? "/").trim() || "/";
  const imageUrl = String(input.image_url ?? "").trim();
  if (!title) errors.title = "Required";
  else if (title.length > 65) errors.title = "Keep it under 65 characters so it is not cut off";
  if (!body) errors.body = "Required";
  else if (body.length > 240) errors.body = "Keep it under 240 characters";
  if (!route.startsWith("/")) errors.route = "Use a path on tweekart.com, starting with /";
  if (imageUrl && !/^https:\/\//.test(imageUrl)) errors.image_url = "Use an https:// image address";
  // A template's [PLACEHOLDERS] must be filled in before it can go out.
  const leftInTitle = placeholdersIn(title);
  const leftInBody = placeholdersIn(body);
  if (!errors.title && leftInTitle.length) errors.title = `Replace ${leftInTitle.join(", ")}`;
  if (!errors.body && leftInBody.length) errors.body = `Replace ${leftInBody.join(", ")}`;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { title, body, route, ...(imageUrl ? { imageUrl } : {}) } };
}

/**
 * The form's request: { route, variants: [{title, body, image_url}, …],
 * ab_mode, test_percent, winner_after_hours, send_at, audience }. Errors are
 * keyed by field; a variant's by "A.title", "B.body" and so on.
 */
export function validatePlan(input: Record<string, unknown>): { ok: true; value: CampaignPlan } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const route = input.route;
  const raw = Array.isArray(input.variants) ? input.variants.slice(0, 2) : [input];
  const variants: CampaignPlan["variants"] = [];
  raw.forEach((v, i) => {
    const key: VariantKey = i === 0 ? "A" : "B";
    const res = validateCampaign({ ...(v as Record<string, unknown>), route });
    if (res.ok) variants.push({ key, ...res.value });
    else for (const [field, msg] of Object.entries(res.errors)) errors[field === "route" ? "route" : `${key}.${field}`] = msg;
  });
  if (raw.length === 0) errors["A.title"] = "Required";

  const audience = input.audience === "test" ? "test" : "all";
  let abMode: AbMode = raw.length < 2 ? "none" : input.ab_mode === "winner" ? "winner" : "split";
  if (audience === "test" && abMode === "winner") abMode = "split";

  let testPercent: number | null = null;
  let winnerAfterHours: number | null = null;
  if (abMode === "winner") {
    testPercent = Math.round(Number(input.test_percent ?? 20));
    winnerAfterHours = Math.round(Number(input.winner_after_hours ?? 4));
    if (!(testPercent >= 10 && testPercent <= 50)) errors.test_percent = "Test on 10–50% of the audience";
    if (!(winnerAfterHours >= 1 && winnerAfterHours <= 48)) errors.winner_after_hours = "Pick the winner after 1–48 hours";
  }

  const now = Date.now();
  let sendAt = new Date(now);
  if (audience === "all" && input.send_at) {
    const t = Date.parse(String(input.send_at));
    if (Number.isNaN(t)) errors.send_at = "Pick a date and time";
    else if (t < now - 5 * 60_000) errors.send_at = "That time has passed";
    else if (t > now + MAX_AHEAD_DAYS * 86_400_000) errors.send_at = `Schedule up to ${MAX_AHEAD_DAYS} days ahead`;
    else sendAt = new Date(Math.max(t, now));
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { variants, abMode, testPercent, winnerAfterHours, sendAt, audience } };
}

/** Everyone with the app installed and signed in. */
export async function campaignAudience(): Promise<string[]> {
  const { data } = await supabaseAdmin().from("push_tokens").select("user_id").limit(20000);
  return [...new Set(((data ?? []) as Array<{ user_id: string }>).map(r => r.user_id))];
}

export async function createCampaign(plan: CampaignPlan, createdBy: string): Promise<CampaignRow> {
  const { data, error } = await supabaseAdmin()
    .from("push_campaigns")
    .insert({
      audience: plan.audience,
      variants: plan.variants.map<StoredVariant>(v => ({ key: v.key, title: v.title, body: v.body, route: v.route, image_url: v.imageUrl ?? null })),
      ab_mode: plan.abMode,
      test_percent: plan.testPercent,
      winner_after_hours: plan.winnerAfterHours,
      send_at: plan.sendAt.toISOString(),
      created_by: createdBy
    })
    .select("*")
    .single();
  if (error) throw new Error(`push_campaigns insert failed: ${error.message}`);
  return data as CampaignRow;
}

/** Stops a campaign that has not gone out yet, or the winner send of an A/B test. */
export async function cancelCampaign(id: string): Promise<CampaignRow | null> {
  const { data } = await supabaseAdmin()
    .from("push_campaigns")
    .update({ status: "cancelled", finished_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", ["scheduled", "testing"])
    .select("*")
    .maybeSingle();
  return (data as CampaignRow | null) ?? null;
}

/** Upcoming and running campaigns first, then the latest finished ones. */
export async function listCampaigns(limit = 25): Promise<CampaignRow[]> {
  const { data } = await supabaseAdmin().from("push_campaigns").select("*").order("created_at", { ascending: false }).limit(limit);
  const rows = (data ?? []) as CampaignRow[];
  const live = (s: CampaignStatus) => (s === "scheduled" || s === "sending" || s === "testing" ? 0 : 1);
  return rows.sort((a, b) => live(a.status) - live(b.status));
}

/**
 * Sends everything that is due: scheduled campaigns, A/B winner sends, and
 * runs that died mid-send. Each row is claimed atomically, so two overlapping
 * runs never send the same campaign.
 */
export async function processDueCampaigns(): Promise<{ processed: Array<{ id: string; sent: number; status: CampaignStatus }> }> {
  const sb = supabaseAdmin();
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 10 * 60_000).toISOString();
  const { data } = await sb
    .from("push_campaigns")
    .select("*")
    .or(
      `and(status.eq.scheduled,send_at.lte.${now.toISOString()}),` +
        `and(status.eq.testing,winner_send_at.lte.${now.toISOString()}),` +
        `and(status.eq.sending,started_at.lt.${staleBefore},attempts.lt.${MAX_ATTEMPTS})`
    )
    .order("send_at")
    .limit(10);

  const processed: Array<{ id: string; sent: number; status: CampaignStatus }> = [];
  for (const row of (data ?? []) as CampaignRow[]) {
    const claimed = await claim(row);
    if (claimed) processed.push(await run(claimed));
  }
  return { processed };
}

async function claim(row: CampaignRow): Promise<CampaignRow | null> {
  const { data } = await supabaseAdmin()
    .from("push_campaigns")
    .update({ status: "sending", started_at: new Date().toISOString(), attempts: row.attempts + 1 })
    .eq("id", row.id)
    .eq("status", row.status)
    .eq("attempts", row.attempts)
    .select("*")
    .maybeSingle();
  return (data as CampaignRow | null) ?? null;
}

async function run(row: CampaignRow): Promise<{ id: string; sent: number; status: CampaignStatus }> {
  const sb = supabaseAdmin();
  const variant = (k: VariantKey) => row.variants.find(v => v.key === k) ?? row.variants[0]!;
  let sent = 0;
  try {
    // A test send goes to the admin only, every variant, so each can be checked on the phone.
    if (row.audience === "test") {
      for (const v of row.variants) sent += await sendVariant(row.id, v, [row.created_by], false);
      return await finish(row, "sent", sent);
    }

    const users = await campaignAudience();

    if (row.phase === "winner") {
      const winner = await pickWinner(row.id);
      sent = await sendVariant(row.id, variant(winner), users, true);
      return await finish(row, "sent", sent, { winner_variant: winner });
    }

    if (row.ab_mode === "none") {
      sent = await sendVariant(row.id, variant("A"), users, true);
      return await finish(row, "sent", sent);
    }

    // A stable shuffle: a resumed run puts everyone in the same group again.
    const ordered = users
      .map(u => ({ u, h: crypto.createHash("sha1").update(`${row.id}:${u}`).digest("hex") }))
      .sort((x, y) => (x.h < y.h ? -1 : 1))
      .map(x => x.u);
    const group = row.ab_mode === "winner" ? ordered.slice(0, testSize(ordered.length, row.test_percent ?? 20)) : ordered;
    const a = group.filter((_, i) => i % 2 === 0);
    const b = group.filter((_, i) => i % 2 === 1);
    sent += await sendVariant(row.id, variant("A"), a, true);
    sent += await sendVariant(row.id, variant("B"), b, true);

    if (row.ab_mode === "winner") {
      const winnerAt = new Date(Date.now() + (row.winner_after_hours ?? 4) * 3_600_000).toISOString();
      await sb
        .from("push_campaigns")
        .update({ status: "testing", phase: "winner", winner_send_at: winnerAt, sent_count: row.sent_count + sent, attempts: 0, last_error: null })
        .eq("id", row.id);
      return { id: row.id, sent, status: "testing" };
    }
    return await finish(row, "sent", sent);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("push campaign failed", row.id, message);
    const status: CampaignStatus = row.attempts >= MAX_ATTEMPTS ? "failed" : row.phase === "winner" ? "testing" : "scheduled";
    await sb.from("push_campaigns").update({ status, last_error: message.slice(0, 500), sent_count: row.sent_count + sent }).eq("id", row.id);
    return { id: row.id, sent, status };
  }
}

async function finish(row: CampaignRow, status: CampaignStatus, sent: number, extra: Record<string, unknown> = {}) {
  await supabaseAdmin()
    .from("push_campaigns")
    .update({ status, finished_at: new Date().toISOString(), sent_count: row.sent_count + sent, last_error: null, ...extra })
    .eq("id", row.id);
  return { id: row.id, sent, status };
}

/** At least two people (one per variant), when the audience allows it. */
function testSize(n: number, percent: number): number {
  if (n <= 2) return n;
  return Math.min(n, Math.max(2, Math.ceil((n * percent) / 100)));
}

/**
 * The variant with the higher open rate among phones it reached. A tie —
 * including no data at all — keeps A, the admin's first choice.
 */
async function pickWinner(campaignId: string): Promise<VariantKey> {
  const { data } = await supabaseAdmin().rpc("push_campaign_variant_rates", { p_id: campaignId });
  const rate = (k: VariantKey) => {
    const r = ((data ?? []) as Array<{ variant: string; delivered: number; opened: number }>).find(x => x.variant === k);
    return r && Number(r.delivered) > 0 ? Number(r.opened) / Number(r.delivered) : 0;
  };
  return rate("B") > rate("A") ? "B" : "A";
}

/** Sends one variant to each user in turn; returns how many were sent (not opted out or already sent). */
async function sendVariant(campaignId: string, v: StoredVariant, userIds: string[], dedupe: boolean): Promise<number> {
  let sent = 0;
  for (const userId of userIds) {
    const ok = await sendPushToUser(userId, {
      type: "campaign",
      category: "offers",
      title: v.title,
      body: v.body,
      route: v.route,
      imageUrl: v.image_url ?? undefined,
      entity: { type: "campaign", id: campaignId },
      variant: v.key,
      pref: "offers",
      ...(dedupe ? { once: {} } : {})
    });
    if (ok) sent++;
  }
  return sent;
}
