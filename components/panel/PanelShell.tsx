"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
  type LucideIcon
} from "lucide-react";

/**
 * Shared chrome for the role panels (admin, seller): a dark rail pinned to the
 * left on desktop, a white top bar, and the page on the usual light canvas.
 *
 * Why the rail is dark and the rest is not: a control panel is somewhere you
 * sit for an hour, and the navigation is the one thing on screen that never
 * changes. Sinking it into navy takes it out of the reading order, so the
 * tables and numbers — what the operator actually came for — own the light.
 *
 * The rail holds plain links and dropdown groups. A group opens in place when
 * the rail is wide; from `md` up the rail can collapse to icons, and then
 * hovering (or focusing) an icon opens a flyout with its label — and, for a
 * group, its pages — so a collapsed rail loses no destination.
 *
 * Icons are React components, which do not survive the server/client boundary,
 * so each panel declares its nav in a client module (AdminPanel, SellerPanel)
 * and this file never has to know which panel it is dressing.
 */

export type PanelNavLink = { href: string; label: string; Icon: LucideIcon };
export type PanelNavChild = { href: string; label: string };
export type PanelNavGroup = { label: string; Icon: LucideIcon; children: PanelNavChild[] };
export type PanelNavItem = PanelNavLink | PanelNavGroup;
export type PanelNavSection = { heading?: string; items: PanelNavItem[] };
export type PanelUser = { name: string; role: string };

const WIDE = 264;
const NARROW = 76;
const COLLAPSE_KEY = "tk-panel-rail-collapsed";

function isGroup(item: PanelNavItem): item is PanelNavGroup {
  return "children" in item;
}

function initialOf(name: string): string {
  const ch = name.trim().charAt(0);
  return ch ? ch.toUpperCase() : "?";
}

/** Every destination in the rail, with the group it sits in (for the top bar and Ctrl-K). */
type FlatLink = { href: string; label: string; Icon: LucideIcon; group: string | null };

function flatten(sections: PanelNavSection[]): FlatLink[] {
  return sections.flatMap(s =>
    s.items.flatMap((item): FlatLink[] =>
      isGroup(item)
        ? item.children.map(c => ({ href: c.href, label: c.label, Icon: item.Icon, group: item.label }))
        : [{ href: item.href, label: item.label, Icon: item.Icon, group: null }]
    )
  );
}

/**
 * Exactly one destination highlights, and it is the most specific match.
 *
 * Testing `startsWith` per item lit up /seller/products and
 * /seller/products/master-sheet together on the master sheet. Longest match
 * wins instead, which also gets /admin right without a special case (every
 * /admin/* href is longer than /admin itself).
 */
function activeLinkOf(links: FlatLink[], pathname: string): FlatLink | null {
  let best: FlatLink | null = null;
  for (const l of links) {
    if (pathname === l.href || pathname.startsWith(`${l.href}/`)) {
      if (!best || l.href.length > best.href.length) best = l;
    }
  }
  return best;
}

type Flyout = { key: string; top: number };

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
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [flyout, setFlyout] = useState<Flyout | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const links = useMemo(() => flatten(sections), [sections]);
  const active = useMemo(() => activeLinkOf(links, pathname), [links, pathname]);

  // The collapsed choice is the operator's, and it should survive a reload.
  // Read after mount: the server cannot know it, and guessing would flash.
  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {
      /* storage blocked — stay wide */
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    setFlyout(null);
    setCollapsed(c => {
      try {
        window.localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        /* storage blocked — the toggle still works for this visit */
      }
      return !c;
    });
  }, []);

  // The group holding the current page is open, so you can always see where
  // you are; groups you opened yourself stay open as you move around.
  useEffect(() => {
    if (active?.group) setOpen(s => (s.has(active.group as string) ? s : new Set(s).add(active.group as string)));
  }, [active]);

  // A drawer or flyout that survived the navigation it triggered would cover
  // the page the tap asked for.
  useEffect(() => {
    setDrawerOpen(false);
    setPaletteOpen(false);
    setFlyout(null);
  }, [pathname]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(o => !o);
        return;
      }
      if (e.key === "Escape") {
        setDrawerOpen(false);
        setFlyout(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The mobile drawer is always the wide rail; collapsing is a desktop choice.
  const narrow = collapsed && !drawerOpen;

  const showFlyout = useCallback(
    (key: string, el: HTMLElement) => {
      if (!narrow) return;
      if (closeTimer.current) clearTimeout(closeTimer.current);
      setFlyout({ key, top: el.getBoundingClientRect().top });
    },
    [narrow]
  );
  // A short grace period lets the pointer cross the gap into the flyout.
  const hideFlyout = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setFlyout(null), 140);
  }, []);
  const keepFlyout = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const toggleGroup = (label: string) =>
    setOpen(s => {
      const n = new Set(s);
      if (n.has(label)) n.delete(label);
      else n.add(label);
      return n;
    });

  const flyoutItem = useMemo(() => {
    if (!flyout) return null;
    for (const s of sections) for (const item of s.items) if (keyOf(item) === flyout.key) return item;
    return null;
  }, [flyout, sections]);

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
        style={{ width: narrow ? NARROW : WIDE }}
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-navy-900 transition-[transform,width] duration-200 ease-tk-out md:translate-x-0 md:visible ${
          drawerOpen ? "translate-x-0" : "-translate-x-full invisible"
        }`}
      >
        <div className={`h-16 shrink-0 flex items-center gap-2.5 border-b border-white/10 ${narrow ? "justify-center px-2" : "px-4"}`}>
          <Link href={backHref} className="flex flex-col gap-1 min-w-0" aria-label="Tweekart home">
            {narrow ? (
              // The cart that opens the lockup, cropped out of the same asset —
              // the mark alone, without inventing a second logo.
              <span className="block w-[30px] h-[28px] overflow-hidden">
                <Image
                  src="/tweekart-logo.png"
                  alt="Tweekart"
                  width={934}
                  height={190}
                  priority
                  className="h-[28px] w-auto max-w-none brightness-0 invert"
                />
              </span>
            ) : (
              <>
                {/* The brand lockup is an orange cart over a navy wordmark, and
                    the wordmark would all but vanish on this rail. Same
                    treatment as the footer — the design system's white lockup
                    on dark: no dedicated white asset exists, so it is inverted. */}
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
              </>
            )}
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

        <div className={`flex-1 overflow-y-auto overflow-x-hidden scrollbar-none py-3 ${narrow ? "px-2" : "px-2.5"}`}>
          {sections.map((section, i) => (
            <div key={section.heading ?? `section-${i}`} className={i === 0 ? "" : narrow ? "mt-2 pt-2 border-t border-white/10" : "mt-4"}>
              {section.heading && !narrow && (
                <div className="px-3 pb-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-ink-400">
                  {section.heading}
                </div>
              )}
              <ul className="space-y-0.5">
                {section.items.map(item => {
                  const key = keyOf(item);
                  const hover = {
                    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => showFlyout(key, e.currentTarget),
                    onMouseLeave: hideFlyout,
                    onFocus: (e: React.FocusEvent<HTMLElement>) => showFlyout(key, e.currentTarget),
                    onBlur: hideFlyout
                  };
                  if (!isGroup(item)) {
                    return (
                      <li key={key} {...hover}>
                        <RailLink item={item} active={active?.href === item.href} narrow={narrow} />
                      </li>
                    );
                  }
                  const groupActive = active?.group === item.label;
                  const expanded = open.has(item.label);
                  return (
                    <li key={key} {...hover}>
                      <RailGroup
                        group={item}
                        activeHref={active?.href ?? null}
                        groupActive={groupActive}
                        expanded={expanded}
                        narrow={narrow}
                        onToggle={() => toggleGroup(item.label)}
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        <div className={`shrink-0 border-t border-white/10 py-2 ${narrow ? "px-2" : "px-2.5"}`}>
          <Link
            href={backHref}
            aria-label={narrow ? backLabel : undefined}
            onMouseEnter={e => showFlyout("__back", e.currentTarget)}
            onMouseLeave={hideFlyout}
            onFocus={e => showFlyout("__back", e.currentTarget)}
            onBlur={hideFlyout}
            className={`flex items-center gap-2.5 py-2 rounded-md text-[13px] font-semibold text-ink-300 hover:bg-white/[0.07] hover:text-white ${
              narrow ? "justify-center px-0" : "px-3"
            }`}
          >
            <ArrowLeft size={16} strokeWidth={1.75} />
            {!narrow && backLabel}
          </Link>
        </div>

        <div className={`shrink-0 border-t border-white/10 py-3 flex items-center gap-2.5 ${narrow ? "flex-col px-2" : "px-3"}`}>
          <span
            className="w-9 h-9 shrink-0 rounded-full bg-orange-500 grid place-items-center font-display font-extrabold text-white text-sm"
            title={narrow ? `${user.name} · ${user.role}` : undefined}
          >
            {initialOf(user.name)}
          </span>
          {!narrow && (
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-bold text-white truncate">{user.name}</span>
              <span className="block text-[11px] text-ink-400 leading-tight">{user.role}</span>
            </span>
          )}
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

      {/* Fixed, not inside the rail: the rail scrolls, and a flyout nested in a
          scrolling box would be clipped at its edge. */}
      {narrow && flyout && (
        <div
          role="menu"
          onMouseEnter={keepFlyout}
          onMouseLeave={hideFlyout}
          className="hidden md:block fixed z-[55] min-w-[200px] max-w-[260px] rounded-lg bg-navy-800 border border-white/10 shadow-lg py-1.5"
          style={{ left: NARROW - 4, top: flyoutTop(flyout.top, flyoutItem) }}
        >
          {flyout.key === "__back" ? (
            <Link href={backHref} className="block px-4 py-2 text-[13px] font-bold text-white hover:bg-white/[0.07]">
              {backLabel}
            </Link>
          ) : flyoutItem && isGroup(flyoutItem) ? (
            <>
              <div className="px-4 pt-1.5 pb-1 text-[13px] font-bold text-white">{flyoutItem.label}</div>
              {flyoutItem.children.map(c => (
                <Link
                  key={c.href}
                  href={c.href}
                  role="menuitem"
                  aria-current={active?.href === c.href ? "page" : undefined}
                  className={`block px-4 py-1.5 text-[13px] ${
                    active?.href === c.href ? "text-white font-semibold bg-white/[0.08]" : "text-ink-300 hover:text-white hover:bg-white/[0.07]"
                  }`}
                >
                  {c.label}
                </Link>
              ))}
            </>
          ) : flyoutItem ? (
            <Link href={flyoutItem.href} role="menuitem" className="block px-4 py-1.5 text-[13px] font-bold text-white hover:bg-white/[0.07]">
              {flyoutItem.label}
            </Link>
          ) : null}
        </div>
      )}

      <div
        data-panel-main
        className="transition-[padding] duration-200 ease-tk-out md:pl-[var(--rail-w)]"
        style={{ ["--rail-w" as string]: `${collapsed ? NARROW : WIDE}px` }}
      >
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
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            title={collapsed ? "Expand navigation" : "Collapse navigation"}
            className="hidden md:grid w-9 h-9 shrink-0 place-items-center rounded-md text-ink-600 hover:bg-ink-100 -ml-2"
          >
            {collapsed ? <PanelLeftOpen size={19} strokeWidth={1.75} /> : <PanelLeftClose size={19} strokeWidth={1.75} />}
          </button>

          <div className="min-w-0">
            <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-ink-500 leading-tight truncate">
              {active?.group ? `${brand} · ${active.group}` : brand}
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

      {paletteOpen && <CommandPalette items={links} onClose={() => setPaletteOpen(false)} />}
    </div>
  );
}

/** Level with the hovered icon, nudged up when a long group would run off the bottom. */
function flyoutTop(anchor: number, item: PanelNavItem | null): number {
  const height = 48 + (item && isGroup(item) ? item.children.length * 34 : 0);
  return Math.max(8, Math.min(anchor, window.innerHeight - height - 8));
}

function keyOf(item: PanelNavItem): string {
  return isGroup(item) ? `group:${item.label}` : item.href;
}

function ActiveBar() {
  return <span aria-hidden className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-sm bg-orange-500" />;
}

function RailLink({ item, active, narrow }: { item: PanelNavLink; active: boolean; narrow: boolean }) {
  const { href, label, Icon } = item;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={narrow ? label : undefined}
      className={`relative flex items-center gap-2.5 py-2 rounded-md text-[13px] font-semibold transition-colors ${
        narrow ? "justify-center px-0 h-10" : "pl-3.5 pr-3"
      } ${active ? "bg-white/[0.12] text-white" : "text-ink-300 hover:bg-white/[0.07] hover:text-white"}`}
    >
      {active && <ActiveBar />}
      <Icon size={narrow ? 18 : 16} strokeWidth={1.75} className="shrink-0" />
      {!narrow && <span className="truncate">{label}</span>}
    </Link>
  );
}

/**
 * A dropdown group. Wide: the header toggles its pages open in place, on a
 * slightly raised panel so the open group reads as one block. Narrow: the icon
 * goes straight to the group's first page; the flyout lists the rest.
 */
function RailGroup({
  group,
  activeHref,
  groupActive,
  expanded,
  narrow,
  onToggle
}: {
  group: PanelNavGroup;
  activeHref: string | null;
  groupActive: boolean;
  expanded: boolean;
  narrow: boolean;
  onToggle: () => void;
}) {
  const { label, Icon, children } = group;
  if (narrow) {
    return (
      <Link
        href={children[0]?.href ?? "#"}
        aria-label={label}
        aria-haspopup="menu"
        className={`relative flex items-center justify-center h-10 rounded-md transition-colors ${
          groupActive ? "bg-white/[0.12] text-white" : "text-ink-300 hover:bg-white/[0.07] hover:text-white"
        }`}
      >
        {groupActive && <ActiveBar />}
        <Icon size={18} strokeWidth={1.75} className="shrink-0" />
      </Link>
    );
  }
  const panelId = `rail-group-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className={`rounded-md ${expanded ? "bg-white/[0.04]" : ""}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={panelId}
        className={`relative w-full flex items-center gap-2.5 pl-3.5 pr-3 py-2 rounded-md text-[13px] font-semibold transition-colors ${
          groupActive && !expanded ? "bg-white/[0.12] text-white" : groupActive ? "text-white" : "text-ink-300 hover:bg-white/[0.07] hover:text-white"
        }`}
      >
        {groupActive && !expanded && <ActiveBar />}
        <Icon size={16} strokeWidth={1.75} className="shrink-0" />
        <span className="truncate flex-1 text-left">{label}</span>
        <ChevronDown size={15} strokeWidth={2} className={`shrink-0 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
      </button>
      {/* Grid-rows animates the height without measuring it. */}
      <div
        id={panelId}
        className={`grid transition-[grid-template-rows] duration-200 ease-tk-out ${expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className="overflow-hidden" aria-hidden={!expanded}>
          <ul className="pb-1.5 pt-0.5">
            {children.map(c => {
              const on = activeHref === c.href;
              return (
                <li key={c.href}>
                  <Link
                    href={c.href}
                    tabIndex={expanded ? undefined : -1}
                    aria-current={on ? "page" : undefined}
                    className={`relative block pl-[42px] pr-3 py-1.5 rounded-md text-[13px] transition-colors ${
                      on ? "text-white font-semibold bg-white/[0.08]" : "text-ink-400 hover:text-white hover:bg-white/[0.05]"
                    }`}
                  >
                    {on && <ActiveBar />}
                    <span className="block truncate">{c.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

/**
 * Ctrl/Cmd-K jump list over the panel's own nav. It searches what the rail
 * already holds rather than the catalogue, so it stays honest about its reach:
 * every result is a page this role can open. Group pages read "Group › Page".
 */
function CommandPalette({ items, onClose }: { items: FlatLink[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const router = useRouter();
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      i => i.label.toLowerCase().includes(q) || (i.group ?? "").toLowerCase().includes(q) || i.href.toLowerCase().includes(q)
    );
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
                  <span className="truncate">
                    {item.group && <span className="text-ink-500 font-normal">{item.group} › </span>}
                    {item.label}
                  </span>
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
