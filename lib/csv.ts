// Minimal RFC 4180 CSV serializer. Quotes fields containing commas, quotes, or
// newlines and doubles embedded quotes. Prepends a UTF-8 BOM so spreadsheet apps
// (notably Excel) read non-ASCII — item names, ₹ — correctly.
export function toCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const esc = (v: string | number | null | undefined): string => {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [headers, ...rows].map(r => r.map(esc).join(",")).join("\r\n");
}

// Standard headers for a CSV download response.
export function csvResponse(csv: string, filename: string): Response {
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store"
    }
  });
}
