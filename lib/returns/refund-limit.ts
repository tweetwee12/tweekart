/**
 * How much a return may refund (pure, unit-tested in
 * tests/e2e/return-refund-limit.spec.ts).
 *
 * A return refunds GOODS: the returned lines as the customer paid for them —
 * each line's share of the order's coupon taken off, as the invoice and
 * place_order apportion it. Delivery is not part of it. The refund becomes the
 * seller's credit note (return_items_fill → issue_return_credit_notes), and a
 * credit note can only reduce what its invoice charged — refunding the whole
 * order total for one returned item used to issue a credit note larger than
 * the item's invoice line, and pay the customer back for goods they kept. A
 * delivery refund, when deserved, goes through the admin's own refund, which
 * issues no credit note.
 *
 * It is also never more than the customer has left to get back on the order.
 */

export type RefundLine = { id: string; line_total: number };

/** Rupees of goods on the returned lines, after the coupon. `itemIds` null = every line. */
export function returnGoodsValue(lines: RefundLine[], itemIds: string[] | null, subtotal: number, discount: number): number {
  const factor = subtotal > 0 ? Math.max(0, subtotal - discount) / subtotal : 1;
  const picked = itemIds ? lines.filter(l => itemIds.includes(l.id)) : lines;
  const value = picked.reduce((s, l) => s + Number(l.line_total) * factor, 0);
  return Math.round(value);
}

export function maxReturnRefund(o: { goods: number; orderTotal: number; alreadyRefunded: number }): number {
  return Math.max(0, Math.min(o.goods, Math.round(o.orderTotal - o.alreadyRefunded)));
}
