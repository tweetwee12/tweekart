import { expect, test } from "@playwright/test";
import { generateOtpCode, hashOtpCode, verifyOtpHash } from "../../lib/otp/code";

const SECRET = "test-secret";

test.describe("otp code helpers", () => {
  test("generates a 6-digit numeric code", () => {
    for (let i = 0; i < 50; i++) {
      expect(generateOtpCode()).toMatch(/^\d{6}$/);
    }
  });

  test("hash verifies the same code and rejects a wrong one", () => {
    const code = "123456";
    const hash = hashOtpCode(code, SECRET);
    expect(verifyOtpHash("123456", hash, SECRET)).toBe(true);
    expect(verifyOtpHash("654321", hash, SECRET)).toBe(false);
  });

  test("hash is not the plaintext code", () => {
    const hash = hashOtpCode("123456", SECRET);
    expect(hash).not.toContain("123456");
  });
});
