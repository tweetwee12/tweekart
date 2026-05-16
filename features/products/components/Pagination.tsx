import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

// Server component — builds page-link hrefs that preserve the current query
// string. Renders nothing when the result fits on a single page.
export function Pagination({
  currentPage,
  total,
  pageSize,
  searchParams
}: {
  currentPage: number;
  total: number;
  pageSize: number;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;

  // Build href for a given page, preserving every other param.
  function hrefFor(page: number): string {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(searchParams)) {
      if (k === "page") continue;
      if (Array.isArray(v)) v.forEach(item => params.append(k, item));
      else if (v != null) params.set(k, v);
    }
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return qs ? `?${qs}` : "?";
  }

  // Compact page window: always show first, last, current ±1, with ellipses.
  const pageNums = new Set<number>([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  const pages = Array.from(pageNums).filter(n => n >= 1 && n <= totalPages).sort((a, b) => a - b);

  return (
    <nav className="flex items-center justify-center gap-1 mt-8" aria-label="Pagination">
      <Link
        href={hrefFor(Math.max(1, currentPage - 1))}
        aria-disabled={currentPage === 1}
        className={`h-9 px-3 rounded-md border border-ink-200 inline-flex items-center gap-1 text-[13px] font-semibold ${
          currentPage === 1 ? "text-ink-300 pointer-events-none" : "text-ink-700 hover:bg-ink-100"
        }`}
      >
        <ChevronLeft size={14} strokeWidth={2} /> Prev
      </Link>

      {pages.map((p, i) => {
        const prev = pages[i - 1];
        const gap = prev !== undefined && p - prev > 1;
        return (
          <span key={p} className="flex items-center gap-1">
            {gap && <span className="text-ink-400 px-1">…</span>}
            <Link
              href={hrefFor(p)}
              aria-current={p === currentPage ? "page" : undefined}
              className={`h-9 min-w-9 px-2 rounded-md inline-flex items-center justify-center text-[13px] font-bold ${
                p === currentPage
                  ? "bg-navy-800 text-white"
                  : "border border-ink-200 text-ink-700 hover:bg-ink-100"
              }`}
            >
              {p}
            </Link>
          </span>
        );
      })}

      <Link
        href={hrefFor(Math.min(totalPages, currentPage + 1))}
        aria-disabled={currentPage === totalPages}
        className={`h-9 px-3 rounded-md border border-ink-200 inline-flex items-center gap-1 text-[13px] font-semibold ${
          currentPage === totalPages ? "text-ink-300 pointer-events-none" : "text-ink-700 hover:bg-ink-100"
        }`}
      >
        Next <ChevronRight size={14} strokeWidth={2} />
      </Link>
    </nav>
  );
}
