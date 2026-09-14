/**
 * Code 128 (subset B) barcode encoding — no dependency, no canvas.
 *
 * Shipping labels are scanned, not read: the courier's handheld wants the
 * order number as bars, and a printed label without one gets keyed in by hand
 * at the hub (which is where wrong-parcel mis-scans come from). Code 128B is
 * the right symbology here — it carries the full ASCII range, so `TK-4421-9182`
 * encodes as-is, and every retail/logistics scanner in India reads it.
 *
 * The encoder returns bar/space WIDTHS in modules, which the caller renders as
 * SVG rects. Deliberately not a canvas/PNG: an SVG barcode stays crisp at the
 * printer's real DPI, and the browser print dialog is the whole delivery
 * mechanism (see PrintLabelsButton).
 */

/**
 * The 107 Code 128 element patterns, indexed by code value. Each is six digits
 * giving the widths of bar,space,bar,space,bar,space in modules — except STOP
 * (106), which is seven. Straight from the symbology spec; do not "tidy".
 */
const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112"
];

const START_B = 104;
const STOP = 106;

/** One element of the symbol: a bar (ink) or a space (paper), `width` modules wide. */
export type BarcodeElement = { bar: boolean; width: number };

export type Barcode = {
  elements: BarcodeElement[];
  /** Total width in modules — the SVG viewBox width, so rendering is resolution-free. */
  modules: number;
  /** The text actually encoded, after unsupported characters were dropped. */
  value: string;
};

/**
 * Encode `text` as Code 128B. Characters outside the printable ASCII range the
 * subset covers (32–126) are dropped rather than mangled — an order number with
 * a stray character still yields a scannable symbol for the rest.
 *
 * Returns null for an empty result, so callers can omit the barcode block
 * entirely instead of printing an empty box.
 */
export function encodeCode128(text: string): Barcode | null {
  const chars = Array.from(text).filter(c => {
    const code = c.charCodeAt(0);
    return code >= 32 && code <= 126;
  });
  if (chars.length === 0) return null;

  const values = chars.map(c => c.charCodeAt(0) - 32);

  // Checksum: START value plus each data value weighted by its 1-based
  // position, modulo 103.
  let sum = START_B;
  values.forEach((v, i) => {
    sum += v * (i + 1);
  });
  const check = sum % 103;

  const codes = [START_B, ...values, check, STOP];

  const elements: BarcodeElement[] = [];
  let modules = 0;
  for (const code of codes) {
    const pattern = PATTERNS[code];
    for (let i = 0; i < pattern.length; i++) {
      const width = Number(pattern[i]);
      // Patterns always start on a bar and alternate from there.
      elements.push({ bar: i % 2 === 0, width });
      modules += width;
    }
  }

  // Quiet zone: 10 modules of paper each side. Scanners need it, and a label
  // laid out edge-to-edge without one reads as "damaged barcode" at the hub.
  const quiet = 10;
  elements.unshift({ bar: false, width: quiet });
  elements.push({ bar: false, width: quiet });
  modules += quiet * 2;

  return { elements, modules, value: chars.join("") };
}
