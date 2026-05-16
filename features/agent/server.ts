import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type {
  CoinSummary,
  LedgerEntry,
  ReferralRegistration,
  ReferredOrder,
  WithdrawalDestination,
  WithdrawalRequest
} from "./types";

// ----------- Balance -----------------------------------------------------

export async function getCoinSummary(agentId: string): Promise<CoinSummary> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("agent_ledger")
    .select("entry_type, status, amount")
    .eq("agent_id", agentId);
  if (error) throw error;

  let confirmed_earned = 0;
  let confirmed_withdrawn = 0;
  let pending_earned = 0;
  for (const row of (data ?? []) as { entry_type: string; status: string; amount: number }[]) {
    if (row.status === "confirmed") {
      if (row.entry_type === "earn" || row.entry_type === "adjustment") {
        // adjustment rows can be positive or negative; either way they affect earned.
        confirmed_earned += row.amount;
      } else if (row.entry_type === "withdraw") {
        confirmed_withdrawn += Math.abs(row.amount);
      } else if (row.entry_type === "reversal") {
        confirmed_earned += row.amount;     // amount stored as negative for reversals
      }
    } else if (row.status === "pending" && row.entry_type === "earn") {
      pending_earned += row.amount;
    }
  }
  return {
    confirmed_balance: confirmed_earned - confirmed_withdrawn,
    confirmed_earned,
    confirmed_withdrawn,
    pending_earned
  };
}

// ----------- Ledger ------------------------------------------------------

export async function listLedger(agentId: string, limit = 100): Promise<LedgerEntry[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("agent_ledger")
    .select("id, entry_type, status, amount, source, related_order_id, note, created_at")
    .eq("agent_id", agentId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as LedgerEntry[];
}

// ----------- Withdrawals -------------------------------------------------

export async function createWithdrawal(
  agentId: string,
  amount: number,
  destination: WithdrawalDestination
): Promise<{ ok: true; withdrawal: WithdrawalRequest } | { ok: false; reason: string }> {
  if (!Number.isInteger(amount) || amount < 100) {
    return { ok: false, reason: "min_amount" };
  }
  const summary = await getCoinSummary(agentId);
  if (amount > summary.confirmed_balance) {
    return { ok: false, reason: "insufficient_balance" };
  }

  const sb = await supabaseServer();
  // Check for an existing pending withdrawal — prevent duplicates that would race the balance.
  const { data: existing } = await sb
    .from("agent_withdrawals")
    .select("id")
    .eq("agent_id", agentId)
    .eq("status", "pending")
    .maybeSingle();
  if (existing) return { ok: false, reason: "pending_exists" };

  const { data: row, error } = await sb
    .from("agent_withdrawals")
    .insert({ agent_id: agentId, amount, destination, status: "pending" })
    .select("*")
    .single();
  if (error || !row) return { ok: false, reason: error?.message ?? "insert_failed" };

  // Record a pending debit on the ledger so the balance reflects the hold immediately.
  await sb.from("agent_ledger").insert({
    agent_id: agentId,
    entry_type: "withdraw",
    status: "pending",
    amount: -amount,
    source: "withdrawal",
    related_withdrawal_id: row.id,
    note: "Withdrawal requested"
  });

  return {
    ok: true,
    withdrawal: {
      id: row.id,
      amount: row.amount,
      destination: row.destination,
      status: row.status,
      requested_at: row.requested_at,
      reviewed_at: null,
      reviewer_note: null,
      paid_at: null,
      utr: null
    }
  };
}

export async function listWithdrawals(agentId: string): Promise<WithdrawalRequest[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("agent_withdrawals")
    .select("*")
    .eq("agent_id", agentId)
    .order("requested_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as WithdrawalRequest[];
}

// ----------- Activity ----------------------------------------------------

export async function recentReferrals(agentId: string, limit = 10): Promise<ReferralRegistration[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("agent_referrals")
    .select("buyer_id, registered_at")
    .eq("agent_id", agentId)
    .order("registered_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as ReferralRegistration[];
}

export async function recentReferredOrders(agentId: string, limit = 10): Promise<ReferredOrder[]> {
  const sb = await supabaseServer();
  // All B2B orders by buyers referred by this agent.
  const { data: refs } = await sb
    .from("agent_referrals")
    .select("buyer_id")
    .eq("agent_id", agentId);
  const buyerIds = (refs ?? []).map((r: { buyer_id: string }) => r.buyer_id);
  if (buyerIds.length === 0) return [];

  const { data: orders, error } = await sb
    .from("b2b_orders")
    .select("id, order_no, user_id, total, status, submitted_at")
    .in("user_id", buyerIds)
    .order("submitted_at", { ascending: false })
    .limit(limit);
  if (error) throw error;

  // Lookup the agent's pending/confirmed coin entries by order so we can show the actual credited amount.
  const orderIds = (orders ?? []).map((o: { id: string }) => o.id);
  const { data: ledger } = await sb
    .from("agent_ledger")
    .select("related_order_id, amount, status")
    .eq("agent_id", agentId)
    .in("related_order_id", orderIds);
  const coinByOrder = new Map<string, { amount: number; status: "pending" | "confirmed" }>();
  for (const row of (ledger ?? []) as { related_order_id: string; amount: number; status: "pending" | "confirmed" }[]) {
    coinByOrder.set(row.related_order_id, { amount: row.amount, status: row.status });
  }

  type OrderRow = { id: string; order_no: string; user_id: string; total: number; status: string; submitted_at: string };
  return ((orders ?? []) as OrderRow[]).map(o => {
    const coin = coinByOrder.get(o.id);
    return {
      order_id: o.id,
      order_no: o.order_no,
      buyer_id: o.user_id,
      amount: o.total,
      coins_earned: coin?.amount ?? 0,
      status: coin?.status === "confirmed" ? "confirmed" : "pending",
      placed_at: o.submitted_at
    };
  });
}

// ----------- Account -----------------------------------------------------

export type AgentAccountSummary = {
  display_name: string;
  referral_code: string;
  commission_pct: number;
  email: string | null;
  created_at: string;
  referrals_count: number;
  last_destination: WithdrawalDestination | null;
};

export async function getAgentAccount(agentId: string): Promise<AgentAccountSummary> {
  const sb = await supabaseServer();

  const { data: agent } = await sb
    .from("agents")
    .select("display_name, referral_code, commission_pct, created_at")
    .eq("user_id", agentId)
    .maybeSingle();

  const { count: refs } = await sb
    .from("agent_referrals")
    .select("id", { count: "exact", head: true })
    .eq("agent_id", agentId);

  const { data: lastW } = await sb
    .from("agent_withdrawals")
    .select("destination")
    .eq("agent_id", agentId)
    .order("requested_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: { user } } = await sb.auth.getUser();

  return {
    display_name: agent?.display_name ?? "",
    referral_code: agent?.referral_code ?? "",
    commission_pct: agent?.commission_pct ?? 0,
    created_at: agent?.created_at ?? "",
    email: user?.email ?? null,
    referrals_count: refs ?? 0,
    last_destination: (lastW?.destination ?? null) as WithdrawalDestination | null
  };
}

// ----------- Referral code redemption ------------------------------------

// Called from the B2B buyer signup flow. Hooks the new user_id to the referral code's owner.
export async function redeemReferralCode(
  newUserId: string,
  code: string
): Promise<{ ok: true } | { ok: false; reason: "code_not_found" | "self_referral" | "already_referred" }> {
  const sb = await supabaseServer();
  const trimmed = code.trim().toUpperCase();
  const { data: agent } = await sb.from("agents").select("user_id").eq("referral_code", trimmed).maybeSingle();
  if (!agent) return { ok: false, reason: "code_not_found" };
  if (agent.user_id === newUserId) return { ok: false, reason: "self_referral" };

  const { data: existing } = await sb
    .from("agent_referrals")
    .select("id")
    .eq("buyer_id", newUserId)
    .maybeSingle();
  if (existing) return { ok: false, reason: "already_referred" };

  const { error } = await sb.from("agent_referrals").insert({
    agent_id: agent.user_id,
    buyer_id: newUserId,
    referral_code: trimmed
  });
  if (error) return { ok: false, reason: "code_not_found" };
  return { ok: true };
}
