// Return reasons (migration 094). Shared by the customer's form, the server
// check and the admin workflow so the three agree. No "server-only".

export type ReturnReasonCode =
  | "damaged"
  | "defective"
  | "wrong_item"
  | "missing_parts"
  | "size_fit"
  | "not_as_described"
  | "changed_mind"
  | "other";

export const RETURN_REASONS: Array<{ code: ReturnReasonCode; label: string; needsPhotos: boolean; sellerFault: boolean }> = [
  { code: "damaged", label: "Arrived damaged", needsPhotos: true, sellerFault: true },
  { code: "defective", label: "Doesn't work / defective", needsPhotos: true, sellerFault: true },
  { code: "wrong_item", label: "Wrong item sent", needsPhotos: true, sellerFault: true },
  { code: "missing_parts", label: "Parts or accessories missing", needsPhotos: true, sellerFault: true },
  { code: "not_as_described", label: "Different from the description or photos", needsPhotos: true, sellerFault: true },
  { code: "size_fit", label: "Size or fit isn't right", needsPhotos: false, sellerFault: false },
  { code: "changed_mind", label: "No longer needed", needsPhotos: false, sellerFault: false },
  { code: "other", label: "Something else", needsPhotos: false, sellerFault: false }
];

export const RETURN_REASON_LABEL: Record<string, string> = Object.fromEntries(RETURN_REASONS.map(r => [r.code, r.label]));

export function isReturnReasonCode(v: unknown): v is ReturnReasonCode {
  return typeof v === "string" && RETURN_REASONS.some(r => r.code === v);
}

/** Damaged, defective, wrong or missing — returnable whatever the listing's terms. */
export function isSellerFault(code: ReturnReasonCode): boolean {
  return RETURN_REASONS.find(r => r.code === code)?.sellerFault ?? false;
}

export const RETURN_PHOTO_MAX = 5;
export const RETURN_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const RETURN_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"] as const;

/** A UPI ID: name@handle. */
export const UPI_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
