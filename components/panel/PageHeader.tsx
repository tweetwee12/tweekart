/**
 * Page header for the role panels: a quiet eyebrow saying where you are, the
 * page title, and the page's actions on the right.
 *
 * The eyebrow carries the section so the title can stay a plain noun — "Orders"
 * under "COMMERCE" rather than "Commerce orders overview".
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && (
          <div className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-ink-500">{eyebrow}</div>
        )}
        <h1 className="font-display font-extrabold text-2xl md:text-3xl tracking-tight mt-0.5">{title}</h1>
        {description && <p className="text-sm text-ink-600 mt-1 max-w-2xl">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}
