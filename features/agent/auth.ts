import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserId } from "@/features/cart/server";
import type { AgentProfile } from "./types";

export type AgentAccess =
  | { ok: true; agent: AgentProfile }
  | { ok: false; reason: "unauthenticated" | "not_agent" | "suspended" };

export async function requireAgent(): Promise<AgentAccess> {
  const userId = await getAuthUserId();
  if (!userId) return { ok: false, reason: "unauthenticated" };
  const sb = await supabaseServer();
  const { data: profile } = await sb
    .from("user_profiles")
    .select("role, status")
    .eq("user_id", userId)
    .maybeSingle();
  if (!profile || profile.role !== "agent") return { ok: false, reason: "not_agent" };
  if (profile.status !== "active") return { ok: false, reason: "suspended" };
  const { data: agent } = await sb
    .from("agents")
    .select("user_id, display_name, referral_code, commission_pct")
    .eq("user_id", userId)
    .maybeSingle();
  if (!agent) return { ok: false, reason: "not_agent" };
  return { ok: true, agent: agent as AgentProfile };
}
