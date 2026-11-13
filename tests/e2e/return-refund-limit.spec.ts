import { expect, test } from "@playwright/test";
import { maxReturnRefund, returnGoodsValue } from "@/lib/returns/refund-limit";

// How much a return may refund: the returned goods as invoiced (after the
// coupon), and never more than the customer has left to get back. Pure.

const lines = [
  { id: "a", line_total: 1000 },
  { id: "b", line_total: 500 }
];

test("the returned lines' value, after the order's coupon", () => {
  // ₹1,500 of goods with ₹150 off: each line keeps 90%.
  expect(returnGoodsValue(lines, ["b"], 1500, 150)).toBe(450);
  expect(returnGoodsValue(lines, ["a", "b"], 1500, 150)).toBe(1350);
});

test("no item list means the whole order's goods", () => {
  expect(returnGoodsValue(lines, null, 1500, 0)).toBe(1500);
});

test("delivery is never part of it", () => {
  // The order total would be 1,560 with ₹60 delivery; the goods are 1,500.
  expect(returnGoodsValue(lines, null, 1500, 0)).toBe(1500);
});

test("an unknown item id adds nothing", () => {
  expect(returnGoodsValue(lines, ["zzz"], 1500, 0)).toBe(0);
});

test("the limit is the goods, or what is left of the order after earlier refunds", () => {
  expect(maxReturnRefund({ goods: 500, orderTotal: 1560, alreadyRefunded: 0 })).toBe(500);
  expect(maxReturnRefund({ goods: 500, orderTotal: 1560, alreadyRefunded: 1200 })).toBe(360);
  expect(maxReturnRefund({ goods: 500, orderTotal: 1560, alreadyRefunded: 2000 })).toBe(0);
});

test("whole rupees, rounded the way credit notes are", () => {
  // ₹999 with a third off.
  expect(returnGoodsValue([{ id: "a", line_total: 999 }], ["a"], 999, 333)).toBe(666);
  expect(returnGoodsValue([{ id: "a", line_total: 101 }], ["a"], 101, 0.5)).toBe(101);
});
