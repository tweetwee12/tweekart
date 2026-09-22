// The shape delete_seller_account() (migration 072) returns, shared by the API
// route and the admin panel dialog. No "server-only" — the dialog is a client
// component and reads these fields off the response.

export type DeleteSellerRefusal = {
  ok: false;
  reason: "has_sales" | "not_found" | "confirm_required" | "confirm_mismatch" | "forbidden";
  business_name?: string;
  // Present on 'has_sales': what is holding the seller, so the panel can say so
  // instead of just refusing.
  order_items?: number;
  parcels?: number;
  b2b_items?: number;
  payouts?: number;
};

export type DeleteSellerSuccess = {
  ok: true;
  business_name: string;
  seller_code: string | null;
  // false = the login was removed too. true = this person also shopped here,
  // so the login survives, demoted to a customer.
  keeps_login: boolean;
  deleted: Record<string, number>;
  auth_user_deleted?: boolean;
  auth_user_error?: string | null;
};

export type DeleteSellerResult = DeleteSellerSuccess | DeleteSellerRefusal;

// One line for the admin, after the fact: what actually went.
export function describeDeletion(r: DeleteSellerSuccess): string {
  const parts: string[] = [];
  const n = (k: string) => r.deleted?.[k] ?? 0;
  if (n("products")) parts.push(`${n("products")} listing${n("products") === 1 ? "" : "s"}`);
  if (n("seller_applications")) parts.push("their application");
  if (n("reviews")) parts.push(`${n("reviews")} review${n("reviews") === 1 ? "" : "s"}`);
  if (n("cart_items") + n("b2b_cart_items")) parts.push(`${n("cart_items") + n("b2b_cart_items")} cart entries`);
  if (n("wishlist_items")) parts.push(`${n("wishlist_items")} wishlist entries`);
  const tail = r.keeps_login
    ? "Their login stays as a customer account, because they have order history of their own."
    : "Their login was removed as well.";
  return parts.length ? `Removed ${parts.join(", ")}. ${tail}` : tail;
}

// What is keeping a seller from being deletable, in words.
export function describeRefusal(r: DeleteSellerRefusal): string {
  if (r.reason !== "has_sales") return "That seller could not be deleted.";
  const bits: string[] = [];
  if (r.order_items) bits.push(`${r.order_items} sold item${r.order_items === 1 ? "" : "s"}`);
  if (r.parcels) bits.push(`${r.parcels} parcel${r.parcels === 1 ? "" : "s"}`);
  if (r.b2b_items) bits.push(`${r.b2b_items} B2B item${r.b2b_items === 1 ? "" : "s"}`);
  if (r.payouts) bits.push(`${r.payouts} payout${r.payouts === 1 ? "" : "s"}`);
  return `This seller has ${bits.join(", ")} in the order record and can't be deleted — invoices and payouts are settled against this account. Suspend them instead: that blocks every action on the account and keeps the record intact.`;
}
