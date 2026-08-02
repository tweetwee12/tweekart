import "server-only";

// A small, deliberately narrow reference table — NOT a full national
// HSN→GST-rate schedule. Fabricating one from memory for a tax-compliance
// context would be irresponsible, so this only covers the HSN chapters this
// marketplace's own catalog actually falls under (PC hardware/electronics —
// see Product/*.csv: motherboards, GPUs, RAM, storage, PSUs, cabinets,
// peripherals, CCTV), where the 18% slab has been stable and uncontroversial
// since GST's 2017 rate schedule. Purely informational — shown next to the
// HSN description, never wired into checkout/invoice math, which stays on
// the flat GST_RATE in lib/pricing.ts (a real per-product rate would be a
// much larger, separate change touching the Postgres order RPCs too).
// Unknown/uncovered chapters return null rather than guessing.
const CHAPTER_RATE: Record<string, number> = {
  "84": 18, // machinery/computers — motherboards, storage, PSUs, printers, cooling
  "85": 18, // electrical/electronic equipment — GPUs, RAM, cables, monitors, speakers, CCTV
  "73": 18, // iron/steel articles — cabinets, racks, mounts
  "39": 18  // plastic articles — cases, packaging
};

export function typicalGstRateForHsn(code: string): number | null {
  const chapter = code.trim().slice(0, 2);
  return CHAPTER_RATE[chapter] ?? null;
}
