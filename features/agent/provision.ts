import "server-only";
import { randomBytes } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Unambiguous alphabet for shareable codes (no 0/O/1/I).
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomReferralCode(len = 6): string {
  const bytes = randomBytes(len);
  let s = "";
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return `TK-${s}`;
}

// Ensure a user promoted to the `agent` role has the backing `agents` row that
// requireAgent() also requires — role alone is not enough. Idempotent: a no-op
// if the row already exists, so demote → re-promote keeps the same
// referral_code and preserves ledger / referral history (we never delete the
// row on demotion; the role gate handles access). Service-role: only call from
// server code after requireAdmin() has passed.
export async function ensureAgentRecord(userId: string): Promise<void> {
  const sb = supabaseAdmin();

  const { data: existing } = await sb.from("agents").select("user_id").eq("user_id", userId).maybeSingle();
  if (existing) return;

  // Friendly default display name from the account email's local part.
  let displayName = "Agent";
  const { data: userRes } = await sb.auth.admin.getUserById(userId);
  const email = userRes?.user?.email ?? "";
  if (email) displayName = email.split("@")[0];

  // Insert with a unique referral code; commission_pct falls back to the column
  // default (2.5). Retry on the rare collision.
  for (let attempt = 0; attempt < 5; attempt++) {
    const referral_code = randomReferralCode();
    const { error } = await sb.from("agents").insert({ user_id: userId, display_name: displayName, referral_code });
    if (!error) return;
    if (error.code === "23505") {
      // Unique violation: either a concurrent promote already created the row
      // (user_id conflict) or a referral_code collision. If the row now exists,
      // we're done; otherwise retry with a fresh code.
      const { data: now } = await sb.from("agents").select("user_id").eq("user_id", userId).maybeSingle();
      if (now) return;
      continue;
    }
    throw error;
  }
  throw new Error("could not provision agent record (referral code collisions)");
}
