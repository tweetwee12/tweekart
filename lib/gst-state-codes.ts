/**
 * GST state codes — the first two digits of every GSTIN, and the "POS" a
 * GSTR-8 row is keyed on alongside the supplier's GSTIN.
 *
 * The list is the one the GST portal's own GSTR-8 Offline Utility ships on its
 * Master sheet (v7.7), including `96-Foreign Country` and `97-Other Territory`
 * added in release 7.6. Codes 25, 28 and 39 are absent there and absent here:
 * Daman & Diu and Dadra & Nagar Haveli merged into 26, and Andhra Pradesh moved
 * to 37 at the 2014 bifurcation.
 *
 * Addresses in this app store a state NAME (`addresses.state`, snapshotted onto
 * `orders.address_snapshot`), typed or auto-filled from a pincode lookup, so
 * matching is done on a normalised form rather than an exact string.
 */

export type GstState = { code: string; name: string };

export const GST_STATES: GstState[] = [
  { code: "01", name: "Jammu & Kashmir" },
  { code: "02", name: "Himachal Pradesh" },
  { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh" },
  { code: "05", name: "Uttarakhand" },
  { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi" },
  { code: "08", name: "Rajasthan" },
  { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" },
  { code: "11", name: "Sikkim" },
  { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" },
  { code: "14", name: "Manipur" },
  { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" },
  { code: "17", name: "Meghalaya" },
  { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" },
  { code: "20", name: "Jharkhand" },
  { code: "21", name: "Odisha" },
  { code: "22", name: "Chhattisgarh" },
  { code: "23", name: "Madhya Pradesh" },
  { code: "24", name: "Gujarat" },
  { code: "26", name: "Dadra & Nagar Haveli & Daman & Diu" },
  { code: "27", name: "Maharashtra" },
  { code: "29", name: "Karnataka" },
  { code: "30", name: "Goa" },
  { code: "31", name: "Lakshdweep" },
  { code: "32", name: "Kerala" },
  { code: "33", name: "Tamil Nadu" },
  { code: "34", name: "Pondicherry" },
  { code: "35", name: "Andaman & Nicobar Islands" },
  { code: "36", name: "Telangana" },
  { code: "37", name: "Andhra Pradesh" },
  { code: "38", name: "Ladakh" },
  { code: "96", name: "Foreign Country" },
  { code: "97", name: "Other Territory" }
];

/** Spellings customers and pincode lookups actually produce, mapped to a code. */
const ALIASES: Record<string, string> = {
  orissa: "21",
  pondicherry: "34",
  puducherry: "34",
  uttaranchal: "05",
  "jammu and kashmir": "01",
  "jammu & kashmir": "01",
  delhi: "07",
  "new delhi": "07",
  "nct of delhi": "07",
  "national capital territory of delhi": "07",
  lakshadweep: "31",
  lakshdweep: "31",
  "andaman and nicobar islands": "35",
  "andaman & nicobar": "35",
  "dadra and nagar haveli": "26",
  "daman and diu": "26",
  "daman & diu": "26",
  "dadra & nagar haveli": "26",
  chattisgarh: "22",
  chhatisgarh: "22"
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\band\b/g, "&")
    .replace(/[^a-z&]+/g, " ")
    .replace(/\s*&\s*/g, " & ")
    .trim();

const BY_NAME = new Map<string, string>();
for (const s of GST_STATES) BY_NAME.set(norm(s.name), s.code);
for (const [alias, code] of Object.entries(ALIASES)) BY_NAME.set(norm(alias), code);

// Real order data carries "WESTBENGAL" alongside "West Bengal": the state is a
// free-text field customers type. A second index with the separators stripped
// catches those without loosening the exact match above.
const squash = (s: string) => norm(s).replace(/[^a-z]/g, "");
const BY_SQUASHED = new Map<string, string>();
for (const [name, code] of BY_NAME) {
  const key = squash(name);
  // Only when unambiguous — never let squashing collide two different states.
  if (BY_SQUASHED.get(key) !== undefined && BY_SQUASHED.get(key) !== code) BY_SQUASHED.set(key, "");
  else BY_SQUASHED.set(key, code);
}

const BY_CODE = new Map(GST_STATES.map(s => [s.code, s.name]));

/**
 * State name to GST code. Null when it cannot be matched — the caller must
 * surface that rather than guess, because an unmatched state means the POS on a
 * GSTR-8 row would be wrong, and POS decides IGST versus CGST+SGST.
 */
export function stateCodeFromName(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = norm(name);
  if (BY_NAME.has(key)) return BY_NAME.get(key)!;
  // "19-West Bengal" or a bare "19", as the utility's own dropdown writes it.
  const lead = /^(\d{2})\b/.exec(name.trim());
  if (lead && BY_CODE.has(lead[1])) return lead[1];
  const squashed = BY_SQUASHED.get(squash(name));
  if (squashed) return squashed;
  return null;
}

export function stateNameFromCode(code: string | null | undefined): string | null {
  return code ? (BY_CODE.get(code) ?? null) : null;
}

/** "19-West Bengal", the exact form the utility's POS dropdown expects. */
export function posLabel(code: string): string {
  const name = BY_CODE.get(code);
  return name ? `${code}-${name}` : code;
}

/** A GSTIN's own state code — its first two characters, by construction. */
export function stateCodeFromGstin(gstin: string | null | undefined): string | null {
  if (!gstin || gstin.length < 2) return null;
  const code = gstin.slice(0, 2);
  return BY_CODE.has(code) ? code : null;
}
