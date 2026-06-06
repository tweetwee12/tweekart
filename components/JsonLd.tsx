// Renders a schema.org JSON-LD block. Server component — emits a script tag
// crawlers (and AI answer engines) read for structured data. Keep the object
// in sync with what's visibly on the page; invisible/contradictory markup is a
// search-guidelines violation.
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  // Escape `<` so a seller-supplied field containing `</script>` (or `<!--`)
  // can't break out of the script element — the standard safe JSON-LD pattern.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
