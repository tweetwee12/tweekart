import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

export type UserOrderItem = {
  name: string;
  image: string | null;
  qty: number;
  line_total: number;
};

export type UserOrder = {
  id: string;
  order_no: string;
  status: string;
  payment_status: string;
  total: number;
  placed_at: string | null;
  created_at: string;
  items: UserOrderItem[];
};

export async function listUserOrders(userId: string, limit = 30): Promise<UserOrder[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("orders")
    .select(`
      id, order_no, status, payment_status, total, placed_at, created_at,
      items:order_items(name, image, qty, line_total)
    `)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as UserOrder[];
}

export async function countUserOrders(userId: string): Promise<number> {
  const sb = await supabaseServer();
  const { count } = await sb
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  return count ?? 0;
}
