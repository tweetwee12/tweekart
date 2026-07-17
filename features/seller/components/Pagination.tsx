import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

// Server component. Builds prev/next links that preserve the current filter
// params. `params` is the page's current query as a plain record.
export function Pagination({
  basePath,
  params,
  page,
  pageSize,
  total,
  windowed
}: {
  basePath: string;
  params: Record<string, string>;
  page: number;
  pageSize: number;
  total: number;
  windowed?: boolean;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;

  const href = (p: number) => {
    const sp = new URLSearchParams(params);
    if (p <= 1) sp.delete("page");
    else sp.set("page", String(p));
    const qs = sp.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  const arrowBase = "inline-flex items-center gap-1 h-9 px-3 rounded-md border text-[13px] font-semibold";
  const enabled = "border-ink-200 text-ink-700 hover:bg-ink-100";
  const disabled = "border-ink-100 text-ink-300 pointer-events-none";

  return (
    <nav className="flex items-center justify-between gap-3 pt-1" aria-label="Pagination">
      <p className="text-[13px] text-ink-500" style={{ fontVariantNumeric: "tabular-nums" }}>
        {start}–{end} of {windowed ? `${total}+` : total}
      </p>
      <div className="flex items-center gap-2">
        {hasPrev ? (
          <Link href={href(page - 1)} rel="prev" className={`${arrowBase} ${enabled}`}>
            <ChevronLeft size={15} strokeWidth={2} /> Prev
          </Link>
        ) : (
          <span aria-disabled className={`${arrowBase} ${disabled}`}>
            <ChevronLeft size={15} strokeWidth={2} /> Prev
          </span>
        )}
        <span className="text-[13px] text-ink-600 font-semibold px-1" style={{ fontVariantNumeric: "tabular-nums" }}>
          Page {page} of {windowed ? `${totalPages}+` : totalPages}
        </span>
        {hasNext ? (
          <Link href={href(page + 1)} rel="next" className={`${arrowBase} ${enabled}`}>
            Next <ChevronRight size={15} strokeWidth={2} />
          </Link>
        ) : (
          <span aria-disabled className={`${arrowBase} ${disabled}`}>
            Next <ChevronRight size={15} strokeWidth={2} />
          </span>
        )}
      </div>
    </nav>
  );
}
