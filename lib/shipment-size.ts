/**
 * Turning an order's line items into ONE parcel's weight and dimensions.
 *
 * A courier quotes a shipment, not a basket: it wants a single weight and a
 * single L × W × H. An order of three items shipped together is one box, so
 * the per-product figures collected on the listing (migration 056) have to be
 * combined into that box before a rate can be asked for.
 *
 * This is the classic bin-packing problem, which is NP-hard and not worth
 * solving properly for a quote. What matters is that the estimate never comes
 * out SMALLER than reality — under-quoting means the courier bills more than
 * we budgeted and the shortfall is ours. So every rule below rounds against
 * us, and `exact` reports whether the answer is measured or estimated.
 */

import { billableWeightKg, type PackageDimensions } from "./shipping-package";

/** One order line, with whatever package data its product carries. */
export type ShipmentLine = {
  name: string;
  qty: number;
  package_length_cm: number | null;
  package_width_cm: number | null;
  package_height_cm: number | null;
  package_weight_kg: number | null;
};

export type ShipmentSize = {
  weight_kg: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  /** Billable weight — max(actual, volumetric). What the courier charges on. */
  billable_kg: number;
  /**
   * True only when the parcel is a single unit of a single product, so the
   * dimensions are the ones the seller actually measured. Otherwise the box
   * is inferred and the quote is indicative.
   */
  exact: boolean;
};

export type ShipmentSizeResult =
  | { ok: true; size: ShipmentSize }
  // Which lines are missing package data, so the UI can name them rather than
  // just saying "no quote available".
  | { ok: false; reason: "package_not_stated"; missing: string[] };

/**
 * Combine order lines into one parcel.
 *
 * Weight is simply summed — that part is exact whenever every line has a
 * weight.
 *
 * Dimensions use the smallest cube that holds the total volume, then each side
 * is raised to at least the largest corresponding side in the order: a 60 cm
 * item cannot go in a 40 cm box however small the total volume works out to.
 * Without that floor the estimate would under-quote long thin items badly.
 */
export function deriveShipmentSize(lines: ShipmentLine[]): ShipmentSizeResult {
  const missing = lines
    .filter(
      l =>
        !isPositive(l.package_weight_kg) ||
        !isPositive(l.package_length_cm) ||
        !isPositive(l.package_width_cm) ||
        !isPositive(l.package_height_cm)
    )
    .map(l => l.name);
  if (missing.length > 0) return { ok: false, reason: "package_not_stated", missing };
  if (lines.length === 0) return { ok: false, reason: "package_not_stated", missing: [] };

  let weight = 0;
  let volume = 0;
  let maxL = 0;
  let maxW = 0;
  let maxH = 0;
  let units = 0;

  for (const l of lines) {
    const qty = Math.max(1, Math.round(l.qty));
    const L = l.package_length_cm!;
    const W = l.package_width_cm!;
    const H = l.package_height_cm!;
    units += qty;
    weight += l.package_weight_kg! * qty;
    volume += L * W * H * qty;
    maxL = Math.max(maxL, L);
    maxW = Math.max(maxW, W);
    maxH = Math.max(maxH, H);
  }

  // One unit of one product ships as itself — no inference needed, and no
  // reason to inflate a parcel we have exact numbers for.
  const exact = lines.length === 1 && units === 1;

  const dims: PackageDimensions = exact
    ? { length_cm: maxL, width_cm: maxW, height_cm: maxH }
    : (() => {
        // Cube root of the combined volume, floored by the largest item on each
        // axis. Padding is not added on top: the per-product figures are
        // already outer-carton measurements (see lib/shipping-package.ts).
        const side = Math.cbrt(volume);
        return {
          length_cm: round1(Math.max(side, maxL)),
          width_cm: round1(Math.max(side, maxW)),
          height_cm: round1(Math.max(side, maxH))
        };
      })();

  const weight_kg = round3(weight);
  return {
    ok: true,
    size: {
      weight_kg,
      length_cm: dims.length_cm,
      width_cm: dims.width_cm,
      height_cm: dims.height_cm,
      billable_kg: billableWeightKg(weight_kg, dims),
      exact
    }
  };
}

function isPositive(n: number | null | undefined): boolean {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
