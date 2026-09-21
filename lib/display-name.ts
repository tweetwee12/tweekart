import type { User } from "@supabase/supabase-js";

/**
 * Best human label for a signed-in user.
 *
 * Google sign-in puts a real name in `user_metadata`; email/OTP sign-ups have
 * none, so the local part of the address stands in — it is what the person
 * typed, and it is still recognisably them in the panel's account card.
 */
export function displayNameOf(user: User | null | undefined, fallback: string): string {
  const meta = (user?.user_metadata ?? {}) as { full_name?: unknown; name?: unknown };
  const full = typeof meta.full_name === "string" ? meta.full_name.trim() : "";
  if (full) return full;
  const name = typeof meta.name === "string" ? meta.name.trim() : "";
  if (name) return name;
  const local = (user?.email ?? "").split("@")[0];
  return local || fallback;
}
