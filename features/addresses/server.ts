import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { listVerifiedPhones } from "@/features/checkout/phone";
import { normalizeIndianPhone } from "@/lib/phone";
import type { Address, AddressDraft } from "./types";

export type AddressWithVerification = Address & { phone_verified: boolean };

export async function listAddressesWithVerification(userId: string): Promise<AddressWithVerification[]> {
  const [addresses, verified] = await Promise.all([listAddresses(userId), listVerifiedPhones(userId)]);
  return addresses.map((a) => {
    const normalized = normalizeIndianPhone(a.phone);
    return { ...a, phone_verified: normalized != null && verified.has(normalized) };
  });
}

export async function listAddresses(userId: string): Promise<Address[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("addresses")
    .select("*")
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Address[];
}

export async function getAddress(userId: string, id: string): Promise<Address | null> {
  const sb = await supabaseServer();
  const { data, error } = await sb.from("addresses").select("*").eq("user_id", userId).eq("id", id).maybeSingle();
  if (error) throw error;
  return (data as Address) ?? null;
}

export async function createAddress(userId: string, draft: AddressDraft): Promise<Address> {
  const sb = await supabaseServer();
  if (draft.is_default) {
    await sb.from("addresses").update({ is_default: false }).eq("user_id", userId);
  }
  const { data, error } = await sb
    .from("addresses")
    .insert({ ...draft, user_id: userId })
    .select("*")
    .single();
  if (error) throw error;
  return data as Address;
}

export async function deleteAddress(userId: string, id: string): Promise<void> {
  const sb = await supabaseServer();
  await sb.from("addresses").delete().eq("user_id", userId).eq("id", id);
}
