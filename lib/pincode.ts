// Indian PIN codes: 6 digits, first digit 1-9. Mirrors the sellers_pickup_pincode
// check constraint (migration 064).
export function isValidPincode(pincode: string): boolean {
  return /^[1-9][0-9]{5}$/.test(pincode);
}
