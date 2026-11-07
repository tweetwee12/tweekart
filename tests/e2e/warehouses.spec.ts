import { expect, test } from "@playwright/test";
import { warehouseFieldError, warehouseLine, warehouseStateProblem } from "../../lib/warehouses";

const ok = { label: "Howrah godown", line1: "12 Station Road", city: "Howrah", state: "West Bengal", pincode: "711101" };

test.describe("warehouse fields", () => {
  test("a complete warehouse passes", () => {
    expect(warehouseFieldError(ok)).toBeNull();
  });

  test("each field says what is wrong", () => {
    expect(warehouseFieldError({ ...ok, label: " " })?.field).toBe("label");
    expect(warehouseFieldError({ ...ok, label: "x".repeat(41) })?.field).toBe("label");
    expect(warehouseFieldError({ ...ok, line1: "Shop" })?.field).toBe("line1");
    expect(warehouseFieldError({ ...ok, city: "" })?.field).toBe("city");
    expect(warehouseFieldError({ ...ok, pincode: "011101" })?.field).toBe("pincode");
    expect(warehouseFieldError({ ...ok, pincode: "71110" })?.field).toBe("pincode");
  });
});

test.describe("one state per seller", () => {
  test("with a GSTIN: a warehouse in the GSTIN's state is fine", () => {
    expect(warehouseStateProblem({ gstin: "19ABCDE1234F1Z5", state: "West Bengal", otherStates: [] })).toBeNull();
  });

  test("with a GSTIN: another state needs its own GST registration, and the message names both", () => {
    const msg = warehouseStateProblem({ gstin: "19ABCDE1234F1Z5", state: "Assam", otherStates: ["West Bengal"] });
    expect(msg).toContain("registered in West Bengal");
    expect(msg).toContain("separate GST registration in Assam");
  });

  test("with a GSTIN, the GSTIN decides even if an older warehouse is elsewhere", () => {
    expect(warehouseStateProblem({ gstin: "19ABCDE1234F1Z5", state: "West Bengal", otherStates: ["Assam"] })).toBeNull();
  });

  test("no GSTIN: every warehouse in the same state as the others", () => {
    expect(warehouseStateProblem({ gstin: null, state: "West Bengal", otherStates: ["West Bengal"] })).toBeNull();
    expect(warehouseStateProblem({ gstin: null, state: "Assam", otherStates: ["West Bengal"] })).toContain("must be in West Bengal");
  });

  test("no GSTIN and no other warehouse: the first one may be anywhere", () => {
    expect(warehouseStateProblem({ gstin: null, state: "Assam", otherStates: [] })).toBeNull();
  });

  test("an unreadable state is let through, never guessed", () => {
    expect(warehouseStateProblem({ gstin: "19ABCDE1234F1Z5", state: "Uluberia", otherStates: [] })).toBeNull();
  });
});

test("a warehouse reads as one line", () => {
  expect(warehouseLine(ok)).toBe("Howrah godown — 12 Station Road, Howrah, West Bengal 711101");
});
