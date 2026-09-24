import "server-only";
import { firebaseMessaging } from "@/lib/firebase/admin";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type PushMessage = {
  title: string;
  body: string;
  // Delivered to the app as intent extras; the Android app opens the order
  // named by `orderId` when the notification is tapped.
  data?: Record<string, string>;
  // Notifications sharing a tag replace each other in the tray (one per order).
  tag?: string;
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
 * Push to every device a user is signed in on. Never throws: a push is a
 * courtesy on top of an action that has already succeeded, so a Firebase
 * outage or missing credentials must not fail the caller.
 */
export async function sendPushToUser(userId: string, msg: PushMessage): Promise<void> {
  try {
    const sb = supabaseAdmin();
    const { data } = await sb.from("push_tokens").select("token").eq("user_id", userId);
    const tokens = ((data ?? []) as Array<{ token: string }>).map(r => r.token);
    if (tokens.length === 0) return;

    const res = await firebaseMessaging().sendEachForMulticast({
      tokens,
      notification: { title: msg.title, body: msg.body },
      data: msg.data,
      android: {
        priority: "high",
        notification: { channelId: "orders", tag: msg.tag }
      }
    });

    const dead = res.responses.flatMap((r, i) => (!r.success && r.error && DEAD_TOKEN.has(r.error.code) ? [tokens[i]!] : []));
    if (dead.length) await sb.from("push_tokens").delete().in("token", dead);
  } catch (err) {
    console.error("push: send failed", err);
  }
}
