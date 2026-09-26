import "server-only";
import { firebaseMessaging } from "@/lib/firebase/admin";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type NotificationCategory = "orders" | "offers" | "payments" | "account";

export type PushMessage = {
  title: string;
  body: string;
  /** Machine-readable kind, e.g. "order_shipped", "refund_issued". */
  type: string;
  /** The notification centre tab it belongs to. */
  category: NotificationCategory;
  /**
   * Where a tap goes: an app route, which is a website path
   * ("/account/orders/<id>"). Sent in the push and stored in the centre.
   */
  route?: string;
  entity?: { type: string; id: string };
  imageUrl?: string;
  /**
   * Extra push data. The retired Kotlin app opened orders from `orderId`,
   * so order pushes keep sending it alongside `route`.
   */
  data?: Record<string, string>;
  // Notifications sharing a tag replace each other in the tray (one per order).
  tag?: string;
  /**
   * Skip when this customer turned the kind off (migration 079). Order,
   * payment, return and security messages leave it unset: they always go.
   */
  pref?: "reminders" | "offers";
  /**
   * Send at most once per (type, entity) — within `withinDays` if given,
   * otherwise ever. Reminders use it so a cron run can never repeat itself.
   */
  once?: { withinDays?: number };
  /** A/B test variant ("A" / "B") of a campaign, for Push analytics (082). */
  variant?: string;
  /** Devices not to push to (e.g. the one that just signed in). */
  excludeTokens?: string[];
};

// FCM answers these for a token that will never work again (app uninstalled,
// data cleared, token rotated) — the row is deleted rather than retried.
// Not "invalid-argument": a bad payload returns it too, and would wipe every
// good token.
const DEAD_TOKEN = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token"
]);

/**
 * Tell a customer something: record it in their notification centre
 * (migration 078) and push it to every device they are signed in on.
 * Returns false when it was skipped (preference off, or already sent).
 *
 * Never throws: a notification is a courtesy on top of an action that has
 * already succeeded, so a Firebase outage or missing credentials must not
 * fail the caller.
 */
export async function sendPushToUser(userId: string, msg: PushMessage): Promise<boolean> {
  const sb = supabaseAdmin();
  try {
    if (msg.pref) {
      const { data: prefs } = await sb.from("notification_prefs").select("reminders, offers").eq("user_id", userId).maybeSingle();
      if (prefs && (prefs as Record<string, boolean>)[msg.pref] === false) return false;
    }
    if (msg.once) {
      let q = sb.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("type", msg.type);
      q = msg.entity ? q.eq("entity_id", msg.entity.id) : q.is("entity_id", null);
      if (msg.once.withinDays) q = q.gte("created_at", new Date(Date.now() - msg.once.withinDays * 86_400_000).toISOString());
      const { count } = await q;
      if ((count ?? 0) > 0) return false;
    }
  } catch (err) {
    console.error("push: pre-checks failed", err);
    return false;
  }

  // The centre row's id rides along in the push, so a tap can be counted
  // (/api/notifications/opened) and FCM's answer lands on the same row (080).
  let notificationId: string | null = null;
  try {
    const { data: row } = await sb.from("notifications").insert({
      user_id: userId,
      type: msg.type,
      category: msg.category,
      title: msg.title,
      body: msg.body,
      image_url: msg.imageUrl ?? null,
      entity_type: msg.entity?.type ?? null,
      entity_id: msg.entity?.id ?? null,
      deep_link: msg.route ?? null,
      variant: msg.variant ?? null
    }).select("id").single();
    notificationId = (row as { id: string } | null)?.id ?? null;
  } catch (err) {
    console.error("push: could not record notification", err);
  }

  try {
    const { data } = await sb.from("push_tokens").select("token").eq("user_id", userId);
    const skip = new Set(msg.excludeTokens ?? []);
    const tokens = ((data ?? []) as Array<{ token: string }>).map(r => r.token).filter(t => !skip.has(t));
    if (tokens.length === 0) {
      if (notificationId) await sb.from("notifications").update({ devices: 0, delivered: 0, failed: 0 }).eq("id", notificationId);
      return true;
    }

    const res = await firebaseMessaging().sendEachForMulticast({
      tokens,
      notification: { title: msg.title, body: msg.body, ...(msg.imageUrl ? { imageUrl: msg.imageUrl } : {}) },
      data: {
        ...msg.data,
        type: msg.type,
        category: msg.category,
        ...(msg.route ? { route: msg.route } : {}),
        ...(msg.entity ? { entity_type: msg.entity.type, entity_id: msg.entity.id } : {}),
        ...(notificationId ? { notification_id: notificationId } : {})
      },
      android: {
        priority: "high",
        notification: { channelId: "orders", tag: msg.tag }
      }
    });

    const dead = res.responses.flatMap((r, i) => (!r.success && r.error && DEAD_TOKEN.has(r.error.code) ? [tokens[i]!] : []));
    if (dead.length) await sb.from("push_tokens").delete().in("token", dead);
    if (notificationId) {
      const failureCodes = res.responses.flatMap(r => (!r.success ? [r.error?.code ?? "unknown"] : []));
      await sb
        .from("notifications")
        .update({ devices: tokens.length, delivered: res.successCount, failed: res.failureCount, failure_codes: failureCodes.length ? failureCodes : null })
        .eq("id", notificationId);
    }
  } catch (err) {
    console.error("push: send failed", err);
  }
  return true;
}
