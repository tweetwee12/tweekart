import { checkAlternatePhone } from "@/lib/phone";

export type Address = {
  id: string;
  label: string;
  name: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  pincode: string;
  /**
   * A second mobile, 10 digits, never equal to `phone` (migration 090). Ekart
   * requires it on every shipment. Null only on addresses saved before it was
   * asked for; checkout makes the customer add one.
   */
  alternate_phone: string | null;
  is_default: boolean;
  /** Where the customer pinned it on the map (app, migration 086); null when typed by hand. */
  latitude?: number | null;
  longitude?: number | null;
};

export type AddressDraft = Omit<Address, "id" | "is_default"> & { is_default?: boolean };

const REQUIRED: (keyof AddressDraft)[] = ["label", "name", "phone", "alternate_phone", "line1", "city", "state", "pincode"];

export { checkAlternatePhone };

export function validateAddress(d: Partial<AddressDraft>): { ok: true; value: AddressDraft } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  for (const k of REQUIRED) {
    const v = (d as Record<string, unknown>)[k];
    if (typeof v !== "string" || v.trim().length === 0) errors[k] = "Required";
  }
  if (d.pincode && !/^\d{6}$/.test(d.pincode)) errors.pincode = "Enter a valid 6-digit pincode";
  if (d.phone && !/^\+?[\d\s-]{10,15}$/.test(d.phone)) errors.phone = "Enter a valid phone number";
  const alt = checkAlternatePhone(d.alternate_phone, d.phone);
  if (!alt.ok && !errors.alternate_phone) errors.alternate_phone = alt.error;
  if (Object.keys(errors).length > 0 || !alt.ok) return { ok: false, errors };
  return {
    ok: true,
    value: {
      label: d.label!.trim(),
      name: d.name!.trim(),
      phone: d.phone!.trim(),
      alternate_phone: alt.value,
      line1: d.line1!.trim(),
      line2: d.line2?.trim() || null,
      city: d.city!.trim(),
      state: d.state!.trim(),
      pincode: d.pincode!.trim(),
      is_default: !!d.is_default,
      ...coords(d.latitude, d.longitude)
    }
  };
}

/**
 * A map point, only when both halves are real coordinates inside India's
 * bounding box — anything else is dropped rather than failing the address.
 */
function coords(lat: unknown, lng: unknown): { latitude: number; longitude: number } | Record<string, never> {
  const la = Number(lat);
  const lo = Number(lng);
  if (lat == null || lng == null || !Number.isFinite(la) || !Number.isFinite(lo)) return {};
  if (la < 6 || la > 37.5 || lo < 68 || lo > 97.5) return {};
  return { latitude: Math.round(la * 1e6) / 1e6, longitude: Math.round(lo * 1e6) / 1e6 };
}
