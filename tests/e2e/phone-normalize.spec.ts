import { expect, test } from "@playwright/test";
import { normalizeIndianPhone } from "../../lib/phone";

test.describe("normalizeIndianPhone", () => {
  test("normalizes the common Indian formats to E.164", () => {
    expect(normalizeIndianPhone("9876543210")).toBe("+919876543210");
    expect(normalizeIndianPhone("+91 98765 43210")).toBe("+919876543210");
    expect(normalizeIndianPhone("+91-98765-43210")).toBe("+919876543210");
    expect(normalizeIndianPhone("919876543210")).toBe("+919876543210");
    expect(normalizeIndianPhone("09876543210")).toBe("+919876543210");
  });

  test("rejects invalid numbers", () => {
    expect(normalizeIndianPhone("12345")).toBeNull();
    expect(normalizeIndianPhone("98765 4321")).toBeNull();      // 9 digits
    expect(normalizeIndianPhone("98765432101234")).toBeNull();  // too long
    expect(normalizeIndianPhone("abcdefghij")).toBeNull();
    expect(normalizeIndianPhone("")).toBeNull();
    expect(normalizeIndianPhone("5876543210")).toBeNull();      // must start 6-9
  });
});
