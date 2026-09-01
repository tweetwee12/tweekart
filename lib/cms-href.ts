// Normalises the link an admin types into a CMS banner/slide "Link" box.
//
// The box is a free-text field, so people naturally paste what they see in the
// address bar — "tweekart.com/seller/apply". Handed to next/link that is a
// *relative* path, so it resolves against the current page and 404s
// (/products/tweekart.com/seller/apply). Anything pointing at our own domain
// therefore has to come back as a root-relative path.
//
// External links (other domains), anchors, mailto:/tel: and the "#" no-op are
// left exactly as typed.

const OWN_HOSTS = ["tweekart.com", "www.tweekart.com"];

export function normalizeCmsHref(raw: string): string {
  const v = (raw ?? "").trim();
  if (!v || v === "#") return "#";
  // "//host/path" is protocol-relative, not a root path — fall through to the
  // host check below so our own domain still collapses to a path.
  if (v.startsWith("#")) return v;
  if (v.startsWith("/") && !v.startsWith("//")) return v;

  // Strip a protocol if there is one, so "https://tweekart.com/x",
  // "//tweekart.com/x" and a bare "tweekart.com/x" all take the same path.
  const withoutProto = v.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/^\/\//, "");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(v)?.[1]?.toLowerCase();
  if (scheme && scheme !== "http" && scheme !== "https") return v; // mailto:, tel:, …

  const host = withoutProto.split(/[/?#]/)[0].toLowerCase();
  if (OWN_HOSTS.includes(host)) {
    const rest = withoutProto.slice(host.length);
    return rest.startsWith("/") ? rest : `/${rest}`;
  }

  // A real external domain — keep it, but make sure it is absolute so the
  // browser doesn't treat it as a relative path.
  if (scheme) return v;
  if (host.includes(".")) return `https://${withoutProto}`;

  // No scheme, no dot: a bare path someone typed without the leading slash.
  return `/${withoutProto}`;
}
