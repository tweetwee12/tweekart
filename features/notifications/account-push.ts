import "server-only";
import { after } from "next/server";
import { sendPushToUser } from "@/lib/push";

// Account and security notifications. Both are transactional (no preference
// switches them off) and both run after the response, like order pushes.

function schedule(run: () => Promise<unknown>): void {
  const task = () => run().catch(err => console.error("push: account notification failed", err));
  try {
    after(task);
  } catch {
    void task();
  }
}

/** Once ever per account, when it first reaches the app. */
export function notifyWelcome(userId: string): void {
  schedule(() =>
    sendPushToUser(userId, {
      type: "account_welcome",
      category: "account",
      title: "Welcome to Tweekart!",
      body: "Your account is ready. Explore thousands of products with cash on delivery and easy returns.",
      route: "/",
      once: {}
    })
  );
}

/**
 * A device was added to the account: tell its other devices, so an unexpected
 * sign-in is noticed. The new device itself is left out.
 */
export function notifyNewDevice(userId: string, newToken: string): void {
  const when = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  schedule(() =>
    sendPushToUser(userId, {
      type: "security_new_device",
      category: "account",
      title: "New sign-in to your account",
      body: `Your Tweekart account was signed in on another Android device (${when}). If this wasn't you, sign out and contact support.`,
      route: "/account",
      excludeTokens: [newToken]
    })
  );
}
