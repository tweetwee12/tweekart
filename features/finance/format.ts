/** ₹1,234.50 — money with paise, for finance breakdowns. A negative shows as −₹. */
export function inr(n: number): string {
  const sign = n < 0 ? "−" : "";
  return `${sign}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
