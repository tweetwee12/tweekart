import { expect, test } from "@playwright/test";
import { ENROLMENT_RE, isValidEnrolmentId, normalizeEnrolmentId } from "../../lib/gst/enrolment";

/**
 * Sellers with no GSTIN (Notification 37/2023, migration 102).
 *
 * The enrolment-number rules are pinned as plain functions, and must agree with
 * the check constraints in migration 102. The own-state-only rule lives at
 * checkout against the live database; these tests cover what can be checked
 * without placing an order.
 */
test.describe("GST enrolment number", () => {
  test("normalises what people paste", () => {
    expect(normalizeEnrolmentId(" ab12 cd-34/ef56 ")).toBe("AB12CD34EF56");
    expect(normalizeEnrolmentId(null)).toBe("");
    expect(normalizeEnrolmentId(undefined)).toBe("");
  });

  test("accepts letters and digits, 8 to 25 of them", () => {
    expect(isValidEnrolmentId("19ABCDE1234F1Z5")).toBe(true);
    expect(isValidEnrolmentId("ab12cd34")).toBe(true); // normalised first
    expect(isValidEnrolmentId("AB12CD3")).toBe(false); // 7
    expect(isValidEnrolmentId("A".repeat(26))).toBe(false);
    expect(isValidEnrolmentId("")).toBe(false);
  });

  test("matches the database constraint in migration 102", () => {
    expect(ENROLMENT_RE.source).toBe("^[A-Z0-9]{8,25}$");
  });
});

test.describe("enrolment API", () => {
  test("refuses anyone who is not a seller", async ({ request }) => {
    const res = await request.post("/api/seller/gst/enrolment", { data: { enrolment_id: "AB12CD34EF" } });
    expect([401, 403]).toContain(res.status());
  });
});
