import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type {
  CoinSummary,
  LedgerEntry,
  ReferredSeller,
  ReferredSellerProduct,
  WithdrawalDestination,
  WithdrawalRequest
} from "./types";
import { updateAdminProduct } from "@/features/admin/server";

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
  // Withdrawals are held the moment they're requested: the ledger row is written
  // `pending` and stays pending through admin approval, flipping to `confirmed`
  // only at payout. Subtract that hold from the available balance so it drops
  // immediately AND a second request can't be placed against the same coins
  // (over-withdrawal) once the first leaves the `pending` withdrawal state.
  let pending_withdrawn = 0;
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
    } else if (row.status === "pending") {
      if (row.entry_type === "earn") {
        pending_earned += row.amount;
      } else if (row.entry_type === "withdraw") {
        pending_withdrawn += Math.abs(row.amount);
      }
    }
  }
  return {
    confirmed_balance: confirmed_earned - confirmed_withdrawn - pending_withdrawn,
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
  // Block while an earlier withdrawal is still in flight — both `pending` and
  // `approved` (approved-but-not-yet-paid) hold coins that haven't been debited
  // as `confirmed` yet. Stopping at `pending` alone let an approved request free
  // the gate while its coins were still unspent (over-withdrawal).
  const { data: existing } = await sb
    .from("agent_withdrawals")
    .select("id")
    .eq("agent_id", agentId)
    .in("status", ["pending", "approved"])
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

// ----------- Activity (seller-referral focused) --------------------------

export type RecentSellerSignup = {
  seller_id: string;
  business_name: string;
  registered_at: string;
};

export type RecentSellerOrder = {
  order_id: string;
  order_no: string;
  seller_id: string;
  business_name: string;
  amount: number;          // qty × unit_price for this seller's lines in the order
  coins_earned: number;
  status: "pending" | "confirmed";
  placed_at: string;
};

export async function recentSellerSignups(agentId: string, limit = 10): Promise<RecentSellerSignup[]> {
  const sb = await supabaseServer();
  const { data: refs } = await sb
    .from("agent_seller_referrals")
    .select("seller_id, registered_at")
    .eq("agent_id", agentId)
    .order("registered_at", { ascending: false })
    .limit(limit);
  const rows = (refs ?? []) as { seller_id: string; registered_at: string }[];
  if (rows.length === 0) return [];
  const { data: sellers } = await sb
    .from("sellers")
    .select("user_id, business_name")
    .in("user_id", rows.map(r => r.seller_id));
  const nameById = new Map(
    ((sellers ?? []) as { user_id: string; business_name: string }[]).map(s => [s.user_id, s.business_name])
  );
  return rows.map(r => ({
    seller_id: r.seller_id,
    business_name: nameById.get(r.seller_id) ?? "(unknown)",
    registered_at: r.registered_at
  }));
}

// Recent B2B orders that include at least one item from a seller this agent
// referred. The line subtotal is summed so the agent sees the slice that
// drove their attribution.
export async function recentSellerReferralOrders(agentId: string, limit = 10): Promise<RecentSellerOrder[]> {
  const sb = await supabaseServer();
  const { data: refs } = await sb
    .from("agent_seller_referrals")
    .select("seller_id")
    .eq("agent_id", agentId);
  const sellerIds = ((refs ?? []) as { seller_id: string }[]).map(r => r.seller_id);
  if (sellerIds.length === 0) return [];

  const { data: items } = await sb
    .from("b2b_order_items")
    .select(`
      order_id, line_total,
      product:products!inner(seller_id),
      order:b2b_orders!inner(order_no, submitted_at)
    `)
    .in("product.seller_id", sellerIds)
    .order("submitted_at", { referencedTable: "b2b_orders", ascending: false })
    .limit(limit * 4); // overfetch — collapse to (order, seller) below

  type Row = {
    order_id: string;
    line_total: number;
    product: { seller_id: string } | { seller_id: string }[] | null;
    order: { order_no: string; submitted_at: string } | { order_no: string; submitted_at: string }[] | null;
  };
  type GroupKey = string; // `${order_id}::${seller_id}`
  const groups = new Map<GroupKey, RecentSellerOrder>();
  for (const raw of (items ?? []) as Row[]) {
    const product = Array.isArray(raw.product) ? raw.product[0] : raw.product;
    const order = Array.isArray(raw.order) ? raw.order[0] : raw.order;
    const sid = product?.seller_id;
    if (!sid || !order) continue;
    const key = `${raw.order_id}::${sid}`;
    const existing = groups.get(key);
    if (existing) {
      existing.amount += raw.line_total;
    } else {
      groups.set(key, {
        order_id: raw.order_id,
        order_no: order.order_no,
        seller_id: sid,
        business_name: "",          // hydrated below
        amount: raw.line_total,
        coins_earned: 0,
        status: "pending",
        placed_at: order.submitted_at
      });
    }
  }

  const orderIds = Array.from(new Set(Array.from(groups.values()).map(g => g.order_id)));
  const sellerIdsForNames = Array.from(new Set(Array.from(groups.values()).map(g => g.seller_id)));
  // ledger and seller-name lookups both key off the grouped rows above but are
  // independent of each other, so run them concurrently.
  const [{ data: ledger }, { data: sellers }] = await Promise.all([
    sb
      .from("agent_ledger")
      .select("related_order_id, amount, status")
      .eq("agent_id", agentId)
      .in("related_order_id", orderIds),
    sb
      .from("sellers")
      .select("user_id, business_name")
      .in("user_id", sellerIdsForNames)
  ]);
  const coinByOrder = new Map<string, { amount: number; status: "pending" | "confirmed" }>();
  for (const row of (ledger ?? []) as { related_order_id: string; amount: number; status: "pending" | "confirmed" }[]) {
    coinByOrder.set(row.related_order_id, { amount: row.amount, status: row.status });
  }
  const nameById = new Map(
    ((sellers ?? []) as { user_id: string; business_name: string }[]).map(s => [s.user_id, s.business_name])
  );

  return Array.from(groups.values())
    .map(g => {
      const coin = coinByOrder.get(g.order_id);
      return {
        ...g,
        business_name: nameById.get(g.seller_id) ?? "(unknown)",
        coins_earned: coin?.amount ?? 0,
        status: (coin?.status === "confirmed" ? "confirmed" : "pending") as "pending" | "confirmed"
      };
    })
    .sort((a, b) => new Date(b.placed_at).getTime() - new Date(a.placed_at).getTime())
    .slice(0, limit);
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

  // Agents refer sellers, not buyers, since migration 011 (which wiped the
  // legacy agent_referrals/buyer table). Count the live seller-referrals table
  // so this reflects sellers actually attributed to the agent.
  const { count: refs } = await sb
    .from("agent_seller_referrals")
    .select("seller_id", { count: "exact", head: true })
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

// ----------- Referred sellers --------------------------------------------

export async function listReferredSellers(agentId: string): Promise<ReferredSeller[]> {
  const sb = await supabaseServer();
  const { data: refs, error } = await sb
    .from("agent_seller_referrals")
    .select("seller_id, registered_at")
    .eq("agent_id", agentId)
    .order("registered_at", { ascending: false });
  if (error) throw error;

  const rows = (refs ?? []) as { seller_id: string; registered_at: string }[];
  if (rows.length === 0) return [];

  const sellerIds = rows.map(r => r.seller_id);

  // Business names from the sellers table.
  const { data: sellers } = await sb
    .from("sellers")
    .select("user_id, business_name")
    .in("user_id", sellerIds);
  const nameById = new Map(
    ((sellers ?? []) as { user_id: string; business_name: string }[]).map(s => [s.user_id, s.business_name])
  );

  // Product counts per seller.
  const { data: prods } = await sb
    .from("products")
    .select("seller_id")
    .in("seller_id", sellerIds);
  const productCount = new Map<string, number>();
  for (const row of (prods ?? []) as { seller_id: string }[]) {
    productCount.set(row.seller_id, (productCount.get(row.seller_id) ?? 0) + 1);
  }

  // B2B order items where the parent product belongs to one of these sellers.
  // Each row carries the order_id + qty; we'll roll up distinct orders & qty.
  const { data: items } = await sb
    .from("b2b_order_items")
    .select("order_id, qty, product:products!inner(seller_id)")
    .in("product.seller_id", sellerIds);

  type ItemRow = { order_id: string; qty: number; product: { seller_id: string } | { seller_id: string }[] | null };
  const ordersBySeller = new Map<string, Set<string>>();
  const itemsBySeller = new Map<string, number>();
  const orderIdsBySeller = new Map<string, Set<string>>();
  for (const raw of (items ?? []) as ItemRow[]) {
    const product = Array.isArray(raw.product) ? raw.product[0] : raw.product;
    const sid = product?.seller_id;
    if (!sid) continue;
    const orderSet = ordersBySeller.get(sid) ?? new Set<string>();
    orderSet.add(raw.order_id);
    ordersBySeller.set(sid, orderSet);
    itemsBySeller.set(sid, (itemsBySeller.get(sid) ?? 0) + raw.qty);
    const idSet = orderIdsBySeller.get(sid) ?? new Set<string>();
    idSet.add(raw.order_id);
    orderIdsBySeller.set(sid, idSet);
  }

  // Agent ledger entries tied to those orders, summed per seller.
  const allOrderIds = Array.from(new Set(Array.from(orderIdsBySeller.values()).flatMap(s => Array.from(s))));
  const earningsBySeller = new Map<string, number>();
  if (allOrderIds.length > 0) {
    const { data: ledger } = await sb
      .from("agent_ledger")
      .select("amount, status, related_order_id")
      .eq("agent_id", agentId)
      .in("related_order_id", allOrderIds);
    type LedgerRow = { amount: number; status: string; related_order_id: string };
    const orderToSeller = new Map<string, string[]>();
    for (const [sid, set] of orderIdsBySeller) {
      for (const oid of set) {
        const arr = orderToSeller.get(oid) ?? [];
        arr.push(sid);
        orderToSeller.set(oid, arr);
      }
    }
    for (const row of (ledger ?? []) as LedgerRow[]) {
      if (row.status === "rejected") continue;
      const sids = orderToSeller.get(row.related_order_id) ?? [];
      // If an order contains items from multiple referred sellers, credit each
      // — this is a coarse attribution; the commission flow can refine later.
      for (const sid of sids) {
        earningsBySeller.set(sid, (earningsBySeller.get(sid) ?? 0) + row.amount);
      }
    }
  }

  return rows.map(r => ({
    seller_id: r.seller_id,
    business_name: nameById.get(r.seller_id) ?? "(unknown)",
    registered_at: r.registered_at,
    total_products: productCount.get(r.seller_id) ?? 0,
    total_b2b_orders: ordersBySeller.get(r.seller_id)?.size ?? 0,
    total_items_sold: itemsBySeller.get(r.seller_id) ?? 0,
    earnings_credited: earningsBySeller.get(r.seller_id) ?? 0
  }));
}

// Confirms the agent referred this seller. Used as the auth gate before any
// list/edit operation on the seller's catalogue.
export async function agentOwnsSellerReferral(agentId: string, sellerId: string): Promise<boolean> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("agent_seller_referrals")
    .select("seller_id")
    .eq("agent_id", agentId)
    .eq("seller_id", sellerId)
    .maybeSingle();
  return !!data;
}

export async function listReferredSellerProducts(
  agentId: string,
  sellerId: string
): Promise<ReferredSellerProduct[] | null> {
  if (!(await agentOwnsSellerReferral(agentId, sellerId))) return null;
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select(`
      id, slug, name, condition, price, mrp, stock, images,
      approval_status, visible, b2b_available, b2c_available, b2b_moq
    `)
    .eq("seller_id", sellerId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  type Row = {
    id: string; slug: string; name: string;
    condition: "new" | "refurbished";
    price: number; mrp: number; stock: number; images: string[];
    approval_status: "pending" | "approved" | "rejected";
    visible: boolean;
    b2b_available: boolean; b2c_available: boolean; b2b_moq: number | null;
  };
  return ((data ?? []) as Row[]).map(p => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
    condition: p.condition,
    price: p.price,
    mrp: p.mrp,
    stock: p.stock,
    images: p.images,
    approval_status: p.approval_status,
    visible: p.visible,
    channel: p.b2b_available ? "b2b" : "b2c",
    b2b_moq: p.b2b_moq
  }));
}

// Auth gate + delegation to the admin update routine so the agent-edit path
// shares the same write semantics. Returns false if the product isn't owned
// by a seller this agent referred.
export async function updateReferredSellerProduct(
  agentId: string,
  productId: string,
  draft: Parameters<typeof updateAdminProduct>[1],
  flags: Parameters<typeof updateAdminProduct>[2] = {}
): Promise<boolean> {
  const sb = await supabaseServer();
  const { data: product } = await sb
    .from("products")
    .select("seller_id")
    .eq("id", productId)
    .maybeSingle();
  const sellerId = (product as { seller_id: string | null } | null)?.seller_id ?? null;
  if (!sellerId) return false;
  if (!(await agentOwnsSellerReferral(agentId, sellerId))) return false;
  await updateAdminProduct(productId, draft, flags);
  return true;
}

// ----------- Referral code redemption ------------------------------------

export type SellerReferralReason = "code_not_found" | "self_referral" | "already_referred";

// Validates a seller referral code WITHOUT attributing — the read-only checks
// redeemSellerReferralCode also runs, minus the insert. Called at seller-apply
// time so a mistyped/invalid code is rejected up front with a clear reason,
// instead of silently failing at approval and losing the attribution.
// Returns the agent's user id on success so the caller can reuse it.
export async function validateSellerReferralCode(
  sellerUserId: string,
  code: string
): Promise<{ ok: true; agentUserId: string } | { ok: false; reason: SellerReferralReason }> {
  const sb = await supabaseServer();
  const trimmed = code.trim().toUpperCase();
  const { data: agent } = await sb.from("agents").select("user_id").eq("referral_code", trimmed).maybeSingle();
  if (!agent) return { ok: false, reason: "code_not_found" };
  if (agent.user_id === sellerUserId) return { ok: false, reason: "self_referral" };

  const { data: existing } = await sb
    .from("agent_seller_referrals")
    .select("seller_id")
    .eq("seller_id", sellerUserId)
    .maybeSingle();
  if (existing) return { ok: false, reason: "already_referred" };

  return { ok: true, agentUserId: agent.user_id };
}

// Called from the seller application/approval flow to attribute a new seller
// to an agent's referral code. Mirrors redeemReferralCode but targets the
// seller table (one referral per seller).
export async function redeemSellerReferralCode(
  sellerUserId: string,
  code: string
): Promise<{ ok: true } | { ok: false; reason: SellerReferralReason }> {
  const check = await validateSellerReferralCode(sellerUserId, code);
  if (!check.ok) return check;

  const sb = await supabaseServer();
  const { error } = await sb.from("agent_seller_referrals").insert({
    agent_id: check.agentUserId,
    seller_id: sellerUserId,
    referral_code: code.trim().toUpperCase()
  });
  // A concurrent redeem could have claimed this seller between validate and
  // insert; the seller_id primary key surfaces it as a unique violation.
  if (error) return { ok: false, reason: "already_referred" };
  return { ok: true };
}
