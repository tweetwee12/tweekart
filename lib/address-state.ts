import "server-only";
import { lookupPincode } from "@/lib/pincodeLookup";
import { stateCodeFromName, stateNameFromCode } from "@/lib/gst-state-codes";

/**
 * The state an address is saved with.
 *
 * `addresses.state` used to be whatever was typed, and real data carried
 * district names, misspellings ("WAST BANGAL", "W") and once a shop name. Each
 * order copies it, and GST (CGST+SGST vs IGST) and GSTR-8 are keyed on it, so
 * an unrecognisable state left an order's tax unsplit.
 *
 * So the pincode decides, through India Post (the same lookup as /api/pincode):
 * it is what the courier delivers by, and it cannot be misspelt. Only when that
 * lookup is unavailable does the typed state count — and then only a real
 * state, saved under its standard name (lib/gst-state-codes.ts). Anything else
 * is refused with a message the form can show.
 */
export type AddressStateResult =
  | { ok: true; state: string; source: "pincode" | "typed" }
  | { ok: false; error: string };

export async function resolveAddressState(pincode: string, typedState: string | null | undefined): Promise<AddressStateResult> {
  const looked = await lookupPincode(pincode);
  if (looked.ok) {
    const code = stateCodeFromName(looked.state);
    // A name India Post spells in a way the GST list doesn't know is still a
    // real state — keep it rather than refuse a correct address.
    return { ok: true, state: (code && stateNameFromCode(code)) || looked.state, source: "pincode" };
  }
  if (looked.reason === "not_found") {
    // India Post does not know the pincode: fall back to the typed state below.
  }
  const code = stateCodeFromName(typedState ?? null);
  const name = code ? stateNameFromCode(code) : null;
  if (!name || code === "96" || code === "97") {
    return { ok: false, error: "Choose your state from the list" };
  }
  return { ok: true, state: name, source: "typed" };
}
