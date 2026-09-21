/**
 * Shipping package size, dimensions and weight (migration 056).
 *
 * A listing has to say how big and how heavy the parcel is before anything can
 * ship it: couriers quote on the greater of actual and VOLUMETRIC weight, so
 * dimensions are not decoration — a 40 × 40 × 40 cm box of pillows costs the
 * same to move as a 12.8 kg parcel however light it actually is. Ekart
 * (lib/serviceability.ts) wants exactly these four numbers per shipment.
 *
 * The seller picks a package SIZE first and the dimensions follow, pre-filled
 * from the preset and still editable. That ordering is the point: most parcels
 * are one of a handful of shapes, and typing three numbers from scratch is
 * where sellers guess. "custom" is the escape hatch for anything that isn't.
 *
 * Shared by the product form, `validateProductDraft`, and the seller/admin/
 * agent write paths, so the presets and the caps are stated once.
 */

/** One selectable package size. `dims` is null only for `custom`. */
export type PackageSizeOption = {
  value: string;
  label: string;
  /** Pre-filled L × W × H in cm. Null = the seller types their own. */
  dims: { length_cm: number; width_cm: number; height_cm: number } | null;
  /** What typically fits, so a seller can recognise their parcel without a tape measure. */
  example: string;
};

/**
 * The buckets offered, smallest first. Sizes are outer carton dimensions in
 * centimetres — what the courier measures, not the product itself, so they
 * already allow for padding.
 *
 * Order matters: it is the order the tiles render in, and a seller scanning
 * for "mine is about that big" reads it as a ladder.
 */
export const PACKAGE_SIZES: readonly PackageSizeOption[] = [
  {
    value: "envelope",
    label: "Envelope or pouch",
    dims: { length_cm: 30, width_cm: 25, height_cm: 3 },
    example: "Documents, phone case, jewellery, a single t-shirt"
  },
  {
    value: "small",
    label: "Small box",
    dims: { length_cm: 20, width_cm: 15, height_cm: 10 },
    example: "Books, cosmetics, accessories, small electronics"
  },
  {
    value: "medium",
    label: "Medium box",
    dims: { length_cm: 35, width_cm: 25, height_cm: 20 },
    example: "Footwear, apparel sets, kitchenware, a small toy"
  },
  {
    value: "large",
    label: "Large box",
    dims: { length_cm: 50, width_cm: 40, height_cm: 30 },
    example: "Small appliances, bedding, a bulk apparel pack"
  },
  {
    value: "extra_large",
    label: "Extra large box",
    dims: { length_cm: 70, width_cm: 50, height_cm: 40 },
    example: "Large appliances, furniture parts, mattresses"
  },
  {
    value: "custom",
    label: "Custom size",
    dims: null,
    example: "Anything that does not fit the sizes above"
  }
] as const;

export type PackageSize = (typeof PACKAGE_SIZES)[number]["value"];

/**
 * PostgREST `.or()` filter for a product missing any of its four package
 * fields — the listings charged the flat delivery fee and not bookable with
 * Ekart. Shared by the seller and admin product lists.
 */
export const PACKAGE_MISSING_FILTER =
  "package_weight_kg.is.null,package_length_cm.is.null,package_width_cm.is.null,package_height_cm.is.null";

/** Runtime guard — the API takes this off the wire, so it cannot trust the type. */
export function isPackageSize(value: unknown): value is PackageSize {
  return typeof value === "string" && PACKAGE_SIZES.some(p => p.value === value);
}

export function packageSizeOption(value: string): PackageSizeOption | undefined {
  return PACKAGE_SIZES.find(p => p.value === value);
}

// Caps. Generous enough for the largest thing a Tweekart seller lists, tight
// enough that a typo (2000 cm, 500 kg) is caught before it reaches a courier
// quote. Kept in sync with the check constraints in migration 056.
export const MIN_PACKAGE_CM = 1;
export const MAX_PACKAGE_CM = 200;
export const MIN_PACKAGE_KG = 0.01;
export const MAX_PACKAGE_KG = 50;

/**
 * Divisor couriers use to turn cm³ into kg. 5000 is the standard for Indian
 * surface and air freight (Ekart, Delhivery, Bluedart all quote on it).
 */
export const VOLUMETRIC_DIVISOR = 5000;

export type PackageDimensions = { length_cm: number; width_cm: number; height_cm: number };

/** Volumetric ("dimensional") weight in kg, rounded to 2 dp for display. */
export function volumetricWeightKg(d: PackageDimensions): number {
  const cm3 = d.length_cm * d.width_cm * d.height_cm;
  if (!Number.isFinite(cm3) || cm3 <= 0) return 0;
  return Math.round((cm3 / VOLUMETRIC_DIVISOR) * 100) / 100;
}

/**
 * What the courier actually bills: the greater of actual and volumetric
 * weight. This is the number that decides the delivery charge, which is why
 * the form shows it back to the seller rather than only collecting inputs.
 */
export function billableWeightKg(actualKg: number, d: PackageDimensions): number {
  return Math.max(actualKg > 0 ? Math.round(actualKg * 100) / 100 : 0, volumetricWeightKg(d));
}

/** True when dimensions still equal the preset's — see the form's auto-switch to Custom. */
export function dimensionsMatchPreset(size: string, d: Partial<PackageDimensions>): boolean {
  const preset = packageSizeOption(size)?.dims;
  if (!preset) return false;
  return (
    Number(d.length_cm) === preset.length_cm &&
    Number(d.width_cm) === preset.width_cm &&
    Number(d.height_cm) === preset.height_cm
  );
}

/** "30 × 25 × 3 cm" — the label under a preset tile and in read-only summaries. */
export function formatDimensions(d: Partial<PackageDimensions>): string {
  const parts = [d.length_cm, d.width_cm, d.height_cm];
  if (parts.some(n => !Number.isFinite(Number(n)) || Number(n) <= 0)) return "—";
  return `${parts.map(n => trimNumber(Number(n))).join(" × ")} cm`;
}

/** 20.0 → "20", 20.5 → "20.5". Dimensions are stored with one decimal place. */
function trimNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

/**
 * Normalise a dimension/weight read back out of Postgres.
 *
 * `numeric` columns do NOT reliably arrive as JS numbers — the driver hands
 * back '35.0' for an arbitrary-precision type, since not every numeric fits a
 * double. Everything downstream treats these as numbers (`validateProductDraft`
 * checks `typeof === "number"`, the form compares against preset values), so
 * the string has to be converted at the boundary where a row becomes a draft.
 *
 * Null must survive: `Number(null)` is 0, which would turn "no package stated"
 * into a zero-sized box and pre-fill the form with it.
 */
export function toPackageNumber(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
