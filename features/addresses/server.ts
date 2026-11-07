import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { listVerifiedPhones } from "@/features/checkout/phone";
import { normalizeIndianPhone } from "@/lib/phone";
import { checkAlternatePhone, type Address, type AddressDraft } from "./types";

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

/**
 * Adds or changes the alternate number on a saved address — the only edit an
 * address has, because addresses saved before migration 090 have none and
 * checkout will not place an order to one without it.
 */
export async function setAddressAlternatePhone(
  userId: string,
  id: string,
  raw: unknown
): Promise<{ ok: true; address: Address } | { ok: false; status: 400 | 404; error: string }> {
  const address = await getAddress(userId, id);
  if (!address) return { ok: false, status: 404, error: "Address not found" };
  const alt = checkAlternatePhone(typeof raw === "string" ? raw : null, address.phone);
  if (!alt.ok) return { ok: false, status: 400, error: alt.error };
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("addresses")
    .update({ alternate_phone: alt.value })
    .eq("user_id", userId)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return { ok: true, address: data as Address };
}

/**
 * Rewrites a saved address. Orders keep their own snapshot of the address
 * they were placed with, so this never changes where a past order went.
 *
 * A pin dropped on the map (app, migration 086) describes the old doorstep:
 * it is kept only while the street, city and pincode are unchanged, and is
 * replaced when the request carries a new one.
 */
export async function updateAddress(
  userId: string,
  id: string,
  draft: AddressDraft
): Promise<{ ok: true; address: Address } | { ok: false; status: 404 }> {
  const current = await getAddress(userId, id);
  if (!current) return { ok: false, status: 404 };
  const sb = await supabaseServer();

  const moved =
    current.line1 !== draft.line1 ||
    (current.line2 ?? null) !== (draft.line2 ?? null) ||
    current.city !== draft.city ||
    current.pincode !== draft.pincode;
  const coords =
    draft.latitude != null && draft.longitude != null
      ? { latitude: draft.latitude, longitude: draft.longitude }
      : moved
        ? { latitude: null, longitude: null }
        : {};

  // Only ever turned on here; turning the default off happens by making
  // another address the default, so the customer is never left without one.
  if (draft.is_default) {
    await sb.from("addresses").update({ is_default: false }).eq("user_id", userId).neq("id", id);
  }
  const { data, error } = await sb
    .from("addresses")
    .update({
      label: draft.label,
      name: draft.name,
      phone: draft.phone,
      alternate_phone: draft.alternate_phone,
      line1: draft.line1,
      line2: draft.line2,
      city: draft.city,
      state: draft.state,
      pincode: draft.pincode,
      ...(draft.is_default ? { is_default: true } : {}),
      ...coords
    })
    .eq("user_id", userId)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return { ok: true, address: data as Address };
}

/** Makes one saved address the default and clears the flag on the rest. */
export async function setDefaultAddress(
  userId: string,
  id: string
): Promise<{ ok: true; address: Address } | { ok: false; status: 404 }> {
  const current = await getAddress(userId, id);
  if (!current) return { ok: false, status: 404 };
  const sb = await supabaseServer();
  const { error: clearErr } = await sb.from("addresses").update({ is_default: false }).eq("user_id", userId).neq("id", id);
  if (clearErr) throw clearErr;
  const { data, error } = await sb
    .from("addresses")
    .update({ is_default: true })
    .eq("user_id", userId)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return { ok: true, address: data as Address };
}

export async function deleteAddress(userId: string, id: string): Promise<void> {
  const sb = await supabaseServer();
  await sb.from("addresses").delete().eq("user_id", userId).eq("id", id);
}
