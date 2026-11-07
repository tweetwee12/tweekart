/**
 * The rules for a seller's warehouses (migration 109), as pure functions —
 * shared by the server (features/shipping/warehouses.ts) and the seller's form,
 * and unit-tested (tests/e2e/warehouses.spec.ts).
 */
import { stateCodeFromGstin, stateCodeFromName, stateNameFromCode } from "@/lib/gst-state-codes";

/** Enough for a seller with several godowns; a runaway form stops here. */
export const MAX_WAREHOUSES = 10;

export type WarehouseDraft = { label: string; line1: string; city: string; state: string; pincode: string };

export type WarehouseFieldError = { field: keyof WarehouseDraft; message: string };

/** Shape checks, before the pincode lookup and the state rule. */
export function warehouseFieldError(d: WarehouseDraft): WarehouseFieldError | null {
  const label = d.label.trim();
  if (!label) return { field: "label", message: "Give the warehouse a name, like \"Howrah godown\"" };
  if (label.length > 40) return { field: "label", message: "Keep the name under 40 characters" };
  if (d.line1.trim().length < 5) return { field: "line1", message: "Enter the street address" };
  if (!d.city.trim()) return { field: "city", message: "Enter the city" };
  if (!/^[1-9][0-9]{5}$/.test(d.pincode.trim())) return { field: "pincode", message: "Enter a valid 6-digit pincode" };
  return null;
}

/**
 * Whether a warehouse may be in `state` (a state NAME, as resolved from its
 * pincode). All of a seller's warehouses are in one state:
 *  - with a GSTIN, the GSTIN's state — another state needs its own GST
 *    registration (on Tweekart, a separate seller account);
 *  - with no GSTIN, the state their other warehouses are in — such a seller
 *    may supply only within their own state (Notification 37/2023).
 * An unreadable state is let through: refusing on a guess would block a
 * lawful address, and the pincode lookup already chose the state.
 */
export function warehouseStateProblem(opts: {
  gstin: string | null;
  state: string;
  /** States of the seller's OTHER active warehouses. */
  otherStates: string[];
}): string | null {
  const code = stateCodeFromName(opts.state);
  if (!code) return null;
  const here = stateNameFromCode(code) ?? opts.state;
  const gstinCode = stateCodeFromGstin(opts.gstin);
  if (gstinCode) {
    if (gstinCode === code) return null;
    const registered = stateNameFromCode(gstinCode) ?? `state ${gstinCode}`;
    return (
      `Your GSTIN is registered in ${registered}, so you can only ship from ${registered}. ` +
      `A warehouse in ${here} needs a separate GST registration in ${here}.`
    );
  }
  const other = opts.otherStates.map(s => stateCodeFromName(s)).find((c): c is string => !!c && c !== code);
  if (!other) return null;
  const home = stateNameFromCode(other) ?? other;
  return `Without a GSTIN you can sell only within your own state, so every warehouse must be in ${home}.`;
}

/** "Howrah godown — 12 Station Rd, Howrah, West Bengal 711101" */
export function warehouseLine(w: { label: string; line1: string; city: string; state: string; pincode: string }): string {
  return `${w.label} — ${[w.line1, w.city, `${w.state} ${w.pincode}`].join(", ")}`;
}
