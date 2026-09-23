"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, LogOut, Menu, Search, X, type LucideIcon } from "lucide-react";

/**
 * Shared chrome for the role panels (admin, seller): a dark rail pinned to the
 * left on desktop, a white top bar, and the page on the usual light canvas.
 *
 * Why the rail is dark and the rest is not: a control panel is somewhere you
 * sit for an hour, and the navigation is the one thing on screen that never
 * changes. Sinking it into navy takes it out of the reading order, so the
 * tables and numbers — what the operator actually came for — own the light.
 *
 * Icons are React components, which do not survive the server/client boundary,
 * so each panel declares its nav in a client module (AdminPanel, SellerPanel)
 * and this file never has to know which panel it is dressing.
 */

export type PanelNavItem = { href: string; label: string; Icon: LucideIcon };
export type PanelNavSection = { heading?: string; items: PanelNavItem[] };
export type PanelUser = { name: string; role: string };

function initialOf(name: string): string {
  const ch = name.trim().charAt(0);
  return ch ? ch.toUpperCase() : "?";
}

/**
 * Exactly one item highlights, and it is the most specific match.
 *
 * The old sidebars tested `startsWith` per item, so /seller/products and
 * /seller/products/master-sheet both lit up on the master sheet. Longest match
 * wins instead, which also gets /admin right without the special case it used
 * to need (every /admin/* href is longer than /admin itself).
 */
function activeItemOf(sections: PanelNavSection[], pathname: string): PanelNavItem | null {
  let best: PanelNavItem | null = null;
  for (const section of sections) {
    for (const item of section.items) {
      if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
        if (!best || item.href.length > best.href.length) best = item;
      }
    }
  }
  return best;
}

export function PanelShell({
  brand,
  sections,
  user,
  backHref = "/",
  backLabel = "Back to store",
  children
}: {
  /** Short panel name — sits under the mark and as the top bar's eyebrow. */
  brand: string;
  sections: PanelNavSection[];
  user: PanelUser;
  backHref?: string;
  backLabel?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const active = useMemo(() => activeItemOf(sections, pathname), [sections, pathname]);
  const allItems = useMemo(() => sections.flatMap(s => s.items), [sections]);

  // A drawer that survived the navigation it just triggered would cover the
  // page the tap asked for.
  useEffect(() => {
    setDrawerOpen(false);
    setPaletteOpen(false);
  }, [pathname]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(o => !o);
        return;
      }
      if (e.key === "Escape") setDrawerOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="min-h-screen bg-[var(--bg-page)]">
      {/* Scrim is mobile-only: on desktop the rail is part of the layout rather
          than an overlay, so there is nothing to dismiss. */}
      {drawerOpen && (
        <button
          type="button"
          data-panel-scrim
          aria-label="Close navigation"
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-40 bg-[rgba(14,33,49,0.55)] md:hidden"
        />
      )}

      {/* `invisible` when closed, not just translated off-screen — a rail parked
          in the gutter is still in the tab order otherwise. */}
      <nav
        aria-label={`${brand} navigation`}
        data-panel-nav
        className={`fixed inset-y-0 left-0 z-50 w-[264px] flex flex-col bg-navy-900 transition-transform duration-200 ease-tk-out md:translate-x-0 md:visible ${
          drawerOpen ? "translate-x-0" : "-translate-x-full invisible"
        }`}
      >
        <div className="h-16 shrink-0 flex items-center gap-2.5 px-4 border-b border-white/10">
          <Link href={backHref} className="flex flex-col gap-1 min-w-0" aria-label="Tweekart home">
            {/* The brand lockup is an orange cart over a navy wordmark, and the
                wordmark would all but vanish on this rail. Same treatment as the
                footer, which is the design system's white-lockup-on-dark rule:
                no dedicated white asset exists, so the PNG is inverted. */}
            <Image
              src="/tweekart-logo.png"
              alt="Tweekart"
              width={934}
              height={190}
              priority
              className="h-[26px] w-auto brightness-0 invert"
            />
            <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-ink-400 leading-none">
              {brand}
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation"
            className="ml-auto md:hidden w-9 h-9 grid place-items-center rounded-md text-ink-300 hover:bg-white/10 hover:text-white"
          >
            <X size={18} strokeWidth={2} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-3 px-2.5">
          {sections.map((section, i) => (
            <div key={section.heading ?? `section-${i}`} className={i === 0 ? "" : "mt-4"}>
              {section.heading && (
                <div className="px-3 pb-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-ink-400">
                  {section.heading}
                </div>
              )}
              <ul className="space-y-0.5">
                {section.items.map(item => (
                  <li key={item.href}>
                    <RailLink item={item} active={active?.href === item.href} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="shrink-0 border-t border-white/10 px-2.5 py-2">
          <Link
            href={backHref}
            className="flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] font-semibold text-ink-300 hover:bg-white/[0.07] hover:text-white"
          >
            <ArrowLeft size={16} strokeWidth={1.75} />
            {backLabel}
          </Link>
        </div>

        <div className="shrink-0 border-t border-white/10 px-3 py-3 flex items-center gap-2.5">
          <span className="w-9 h-9 shrink-0 rounded-full bg-orange-500 grid place-items-center font-display font-extrabold text-white text-sm">
            {initialOf(user.name)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-bold text-white truncate">{user.name}</span>
            <span className="block text-[11px] text-ink-400 leading-tight">{user.role}</span>
          </span>
          <form action="/auth/signout" method="post" className="shrink-0">
            <button
              type="submit"
              aria-label="Sign out"
              title="Sign out"
              className="w-9 h-9 grid place-items-center rounded-md text-ink-400 hover:bg-white/10 hover:text-white"
            >
              <LogOut size={16} strokeWidth={1.75} />
            </button>
          </form>
        </div>
      </nav>

      <div data-panel-main className="md:pl-[264px]">
        <header
          data-panel-topbar
          className="sticky top-0 z-30 h-16 bg-white border-b border-ink-200 flex items-center gap-3 px-4 md:px-6"
        >
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
            className="md:hidden w-9 h-9 shrink-0 grid place-items-center rounded-md text-ink-600 hover:bg-ink-100"
          >
            <Menu size={20} strokeWidth={2} />
          </button>

          <div className="min-w-0">
            <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-ink-500 leading-tight">
              {brand}
            </div>
            <div className="font-display font-extrabold text-[15px] leading-tight truncate">
              {active?.label ?? "Overview"}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="ml-auto flex items-center gap-2 h-9 rounded-md border border-ink-200 bg-[var(--bg-page)] px-3 text-[13px] text-ink-500 hover:border-ink-300 hover:text-ink-700"
          >
            <Search size={15} strokeWidth={2} />
            <span className="hidden sm:inline">Search pages</span>
            <kbd className="hidden lg:inline font-mono text-[11px] text-ink-400 border border-ink-200 rounded px-1 py-px bg-white">
              Ctrl K
            </kbd>
          </button>
        </header>

        <main data-panel-content className="max-w-[1400px] mx-auto px-4 md:px-6 lg:px-8 py-6">
          {children}
        </main>
      </div>

      {paletteOpen && <CommandPalette items={allItems} onClose={() => setPaletteOpen(false)} />}
    </div>
  );
}

function RailLink({ item, active }: { item: PanelNavItem; active: boolean }) {
  const { href, label, Icon } = item;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`relative flex items-center gap-2.5 pl-3.5 pr-3 py-2 rounded-md text-[13px] font-semibold transition-colors ${
        active ? "bg-white/[0.12] text-white" : "text-ink-300 hover:bg-white/[0.07] hover:text-white"
      }`}
    >
      {active && (
        <span aria-hidden className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-sm bg-orange-500" />
      )}
      <Icon size={16} strokeWidth={1.75} className="shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
}

/**
 * Ctrl/Cmd-K jump list over the panel's own nav. It searches what the rail
 * already holds rather than the catalogue, so it stays honest about its reach:
 * every result is a page this role can open.
 */
function CommandPalette({ items, onClose }: { items: PanelNavItem[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const router = useRouter();
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(i => i.label.toLowerCase().includes(q) || i.href.toLowerCase().includes(q));
  }, [items, query]);

  // A cursor left pointing past the end of a freshly filtered list would make
  // Enter do nothing.
  useEffect(() => setCursor(0), [query]);

  useEffect(() => {
    listRef.current?.querySelector('[data-cursor="true"]')?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const go = useCallback(
    (href: string) => {
      onClose();
      router.push(href);
    },
    [onClose, router]
  );

  return (
    <div
      className="fixed inset-0 z-[60] bg-[rgba(14,33,49,0.55)] flex items-start justify-center p-4 pt-[12vh]"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search pages"
        className="w-full max-w-lg bg-white rounded-xl shadow-pop overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 h-12 border-b border-ink-200">
          <Search size={16} strokeWidth={2} className="text-ink-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Escape") return onClose();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor(c => (results.length ? (c + 1) % results.length : 0));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor(c => (results.length ? (c - 1 + results.length) % results.length : 0));
              }
              if (e.key === "Enter" && results[cursor]) go(results[cursor].href);
            }}
            placeholder="Search pages"
            className="flex-1 h-full outline-none text-sm placeholder:text-ink-400"
          />
          <kbd className="font-mono text-[11px] text-ink-400 border border-ink-200 rounded px-1 py-px">Esc</kbd>
        </div>
        {results.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-ink-500">No page matches that search.</p>
        ) : (
          <ul ref={listRef} className="max-h-80 overflow-y-auto py-1.5">
            {results.map((item, i) => (
              <li key={item.href}>
                <button
                  type="button"
                  data-cursor={i === cursor}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => go(item.href)}
                  className={`w-full flex items-center gap-2.5 px-4 py-2 text-left text-sm font-semibold ${
                    i === cursor ? "bg-ink-100 text-navy-800" : "text-ink-700"
                  }`}
                >
                  <item.Icon size={15} strokeWidth={1.75} className="shrink-0 text-ink-500" />
                  <span className="truncate">{item.label}</span>
                  <span className="ml-auto text-[11px] font-mono text-ink-400 truncate">{item.href}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
