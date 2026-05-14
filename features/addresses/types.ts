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
  is_default: boolean;
};

export type AddressDraft = Omit<Address, "id" | "is_default"> & { is_default?: boolean };

const REQUIRED: (keyof AddressDraft)[] = ["label", "name", "phone", "line1", "city", "state", "pincode"];

export function validateAddress(d: Partial<AddressDraft>): { ok: true; value: AddressDraft } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  for (const k of REQUIRED) {
    const v = (d as Record<string, unknown>)[k];
    if (typeof v !== "string" || v.trim().length === 0) errors[k] = "Required";
  }
  if (d.pincode && !/^\d{6}$/.test(d.pincode)) errors.pincode = "Enter a valid 6-digit pincode";
  if (d.phone && !/^\+?[\d\s-]{10,15}$/.test(d.phone)) errors.phone = "Enter a valid phone number";
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      label: d.label!.trim(),
      name: d.name!.trim(),
      phone: d.phone!.trim(),
      line1: d.line1!.trim(),
      line2: d.line2?.trim() || null,
      city: d.city!.trim(),
      state: d.state!.trim(),
      pincode: d.pincode!.trim(),
      is_default: !!d.is_default
    }
  };
}
