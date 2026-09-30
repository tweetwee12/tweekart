import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sendPushToUser } from "@/lib/push";
import { getAuthEmailMap } from "@/features/admin/server/_auth-users";

// Order-linked support tickets (migration 094): a case number, a thread,
// a status and a first-response target. Customers only ever reach their own
// tickets — every customer function takes the user id from a guard and
// scopes by it; admins reach all of them through requireAdmin() routes.

import { TICKET_TOPICS, type TicketStatus, type TicketTopic } from "./topics";
export { TICKET_TOPICS, TICKET_TOPIC_LABEL, type TicketStatus, type TicketTopic } from "./topics";

export type TicketSummary = {
  id: string;
  case_no: string;
  topic: TicketTopic;
  subject: string;
  status: TicketStatus;
  escalated: boolean;
  order_id: string | null;
  order_no: string | null;
  first_response_due_at: string;
  first_responded_at: string | null;
  created_at: string;
  updated_at: string;
};
export type TicketMessage = { id: string; author_role: "customer" | "support"; body: string; created_at: string };
export type TicketDetail = TicketSummary & { messages: TicketMessage[]; user_email?: string | null };

const COLUMNS =
  "id, case_no, topic, subject, status, escalated, order_id, first_response_due_at, first_responded_at, created_at, updated_at, user_id";

type Row = TicketSummary & { user_id: string };

async function withOrderNos(rows: Row[]): Promise<Row[]> {
  const ids = [...new Set(rows.map(r => r.order_id).filter(Boolean))] as string[];
  if (ids.length === 0) return rows.map(r => ({ ...r, order_no: null }));
  const { data } = await supabaseAdmin().from("orders").select("id, order_no").in("id", ids);
  const byId = new Map(((data ?? []) as Array<{ id: string; order_no: string }>).map(o => [o.id, o.order_no]));
  return rows.map(r => ({ ...r, order_no: r.order_id ? byId.get(r.order_id) ?? null : null }));
}

const strip = ({ user_id: _u, ...t }: Row): TicketSummary => t;

// ----- customer ---------------------------------------------------------------

export async function createTicket(
  userId: string,
  input: { order_id?: string | null; topic: string; subject: string; body: string }
): Promise<{ ok: true; id: string; case_no: string } | { ok: false; reason: string }> {
  const topic = TICKET_TOPICS.some(t => t.id === input.topic) ? (input.topic as TicketTopic) : null;
  if (!topic) return { ok: false, reason: "invalid_topic" };
  const subject = input.subject.trim().slice(0, 140);
  const body = input.body.trim();
  if (subject.length < 3) return { ok: false, reason: "subject_required" };
  if (body.length < 10) return { ok: false, reason: "message_too_short" };
  if (body.length > 4000) return { ok: false, reason: "message_too_long" };

  const sb = supabaseAdmin();
  let orderId: string | null = null;
  if (input.order_id) {
    // Only the customer's own order can be attached.
    const { data: order } = await sb.from("orders").select("id").eq("id", input.order_id).eq("user_id", userId).maybeSingle();
    if (!order) return { ok: false, reason: "order_not_found" };
    orderId = input.order_id;
  }
  const { data, error } = await sb
    .from("support_tickets")
    .insert({ user_id: userId, order_id: orderId, topic, subject })
    .select("id, case_no")
    .single();
  if (error || !data) return { ok: false, reason: error?.message ?? "create_failed" };
  const t = data as { id: string; case_no: string };
  const { error: msgErr } = await sb.from("support_messages").insert({ ticket_id: t.id, author_role: "customer", author_id: userId, body });
  if (msgErr) return { ok: false, reason: msgErr.message };
  return { ok: true, id: t.id, case_no: t.case_no };
}

export async function listUserTickets(userId: string): Promise<TicketSummary[]> {
  const { data, error } = await supabaseAdmin()
    .from("support_tickets")
    .select(COLUMNS)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) return [];
  return (await withOrderNos(data as Row[])).map(strip);
}

export async function countOpenTickets(userId: string): Promise<number> {
  const { count, error } = await supabaseAdmin()
    .from("support_tickets")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .in("status", ["open", "awaiting_customer"]);
  return error ? 0 : count ?? 0;
}

async function loadTicket(id: string, userId?: string): Promise<TicketDetail | null> {
  const sb = supabaseAdmin();
  let q = sb.from("support_tickets").select(COLUMNS).eq("id", id);
  if (userId) q = q.eq("user_id", userId);
  const { data } = await q.maybeSingle();
  if (!data) return null;
  const [row] = await withOrderNos([data as Row]);
  const { data: msgs } = await sb
    .from("support_messages")
    .select("id, author_role, body, created_at")
    .eq("ticket_id", id)
    .order("created_at", { ascending: true });
  const detail: TicketDetail = { ...strip(row), messages: (msgs ?? []) as TicketMessage[] };
  if (!userId) detail.user_email = (await getAuthEmailMap()).get(row.user_id) ?? null;
  return detail;
}

export function getUserTicket(userId: string, id: string): Promise<TicketDetail | null> {
  return loadTicket(id, userId);
}

export async function addCustomerMessage(userId: string, id: string, body: string): Promise<{ ok: boolean; reason?: string }> {
  const text = body.trim();
  if (text.length < 2 || text.length > 4000) return { ok: false, reason: "invalid_message" };
  const sb = supabaseAdmin();
  const { data: t } = await sb.from("support_tickets").select("id, status").eq("id", id).eq("user_id", userId).maybeSingle();
  if (!t) return { ok: false, reason: "not_found" };
  const { error } = await sb.from("support_messages").insert({ ticket_id: id, author_role: "customer", author_id: userId, body: text });
  if (error) return { ok: false, reason: error.message };
  // A customer writing back re-opens the case.
  await sb.from("support_tickets").update({ status: "open", updated_at: new Date().toISOString() }).eq("id", id);
  return { ok: true };
}

/** Escalation is offered once the first-response target has passed unanswered. */
export async function escalateTicket(userId: string, id: string): Promise<{ ok: boolean; reason?: string }> {
  const sb = supabaseAdmin();
  const { data } = await sb
    .from("support_tickets")
    .select("first_response_due_at, first_responded_at, escalated")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  const t = data as { first_response_due_at: string; first_responded_at: string | null; escalated: boolean } | null;
  if (!t) return { ok: false, reason: "not_found" };
  if (t.escalated) return { ok: true };
  if (t.first_responded_at || new Date(t.first_response_due_at).getTime() > Date.now()) return { ok: false, reason: "not_overdue" };
  await sb.from("support_tickets").update({ escalated: true, updated_at: new Date().toISOString() }).eq("id", id);
  return { ok: true };
}

// ----- support (admin) -----------------------------------------------------------

export async function listAdminTickets(filter: "active" | "escalated" | "all"): Promise<Array<TicketSummary & { user_email: string | null }>> {
  let q = supabaseAdmin().from("support_tickets").select(COLUMNS).order("updated_at", { ascending: false }).limit(300);
  if (filter === "active") q = q.in("status", ["open", "awaiting_customer"]);
  if (filter === "escalated") q = q.eq("escalated", true).in("status", ["open", "awaiting_customer"]);
  const { data, error } = await q;
  if (error) return [];
  const emails = await getAuthEmailMap();
  return (await withOrderNos(data as Row[])).map(r => ({ ...strip(r), user_email: emails.get(r.user_id) ?? null }));
}

export function getAdminTicket(id: string): Promise<TicketDetail | null> {
  return loadTicket(id);
}

export async function replyAsSupport(
  adminId: string,
  id: string,
  input: { body?: string; status?: TicketStatus }
): Promise<{ ok: boolean; reason?: string }> {
  const sb = supabaseAdmin();
  const { data } = await sb.from("support_tickets").select("user_id, case_no, first_responded_at").eq("id", id).maybeSingle();
  const t = data as { user_id: string; case_no: string; first_responded_at: string | null } | null;
  if (!t) return { ok: false, reason: "not_found" };
  const text = (input.body ?? "").trim();
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { updated_at: now };
  if (text) {
    const { error } = await sb.from("support_messages").insert({ ticket_id: id, author_role: "support", author_id: adminId, body: text });
    if (error) return { ok: false, reason: error.message };
    if (!t.first_responded_at) patch.first_responded_at = now;
    patch.status = input.status ?? "awaiting_customer";
  } else if (input.status) {
    patch.status = input.status;
  } else {
    return { ok: false, reason: "nothing_to_do" };
  }
  await sb.from("support_tickets").update(patch).eq("id", id);
  if (text) {
    await sendPushToUser(t.user_id, {
      title: `Reply on ${t.case_no}`,
      body: "Tweekart support has replied to your request. Tap to read it.",
      type: "support_reply",
      category: "account",
      route: `/account/support/${id}`,
      entity: { type: "support_ticket", id }
    }).catch(() => false);
  }
  return { ok: true };
}
