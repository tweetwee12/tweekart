"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { TrendPoint } from "@/features/admin/server/sales";
import type { SalesGrain } from "@/features/admin/sales-query";
import { bucketLabel, compactMoney, money } from "./format";

// Hand-drawn SVG like the rest of the panel (no chart library in this app).
// Series colours were run through the dataviz palette validator against the
// white card: every pair clears the colour-blind and normal-vision floors. The
// brand navies were rejected — as a data mark they read as black.
const SERIES = {
  gross: { label: "Gross sales", color: "#2F7DD6" },
  net: { label: "Net sales", color: "#168A52" },
  commission: { label: "Platform commission", color: "#d55181" }
} as const;
type Metric = keyof typeof SERIES;

const CHANNEL = {
  b2c: { label: "B2C", color: "#d55181" },
  b2b: { label: "B2B", color: "#3B5BB5" }
} as const;

const M = { top: 14, right: 12, bottom: 28, left: 58 };
const H = 260;

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(720);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** A rounded axis maximum and four ticks under it. */
function niceScale(max: number): number[] {
  if (max <= 0) return [0, 1, 2, 3, 4].map(i => i * 250);
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(s => s * mag).find(s => s >= raw) ?? raw;
  return [0, 1, 2, 3, 4].map(i => i * step);
}

function labelEvery(n: number, width: number): number {
  const fit = Math.max(2, Math.floor((width - M.left - M.right) / 64));
  return Math.max(1, Math.ceil(n / fit));
}

function Tooltip({ x, width, children }: { x: number; width: number; children: React.ReactNode }) {
  const left = Math.min(Math.max(x + 12, 0), width - 200);
  return (
    <div
      className="pointer-events-none absolute top-2 z-10 w-[188px] rounded-lg border border-ink-200 bg-white px-3 py-2 shadow-md text-[12px]"
      style={{ left }}
    >
      {children}
    </div>
  );
}

function Swatch({ color }: { color: string }) {
  return <span className="inline-block w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: color }} />;
}

export function SalesTrendChart({
  points,
  grain,
  grainHrefs
}: {
  points: TrendPoint[];
  grain: SalesGrain;
  /** Omitted inside a drawer, where changing the grain would navigate the page away. */
  grainHrefs?: Record<SalesGrain, string>;
}) {
  const [on, setOn] = useState<Record<Metric, boolean>>({ gross: true, net: true, commission: true });
  const [hover, setHover] = useState<number | null>(null);
  const [ref, width] = useWidth<HTMLDivElement>();
  const active = (Object.keys(SERIES) as Metric[]).filter(m => on[m]);
  const max = Math.max(0, ...points.flatMap(p => active.map(m => p[m])));
  const ticks = niceScale(max);
  const top = ticks[ticks.length - 1] || 1;
  const iw = width - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const x = (i: number) => M.left + (points.length <= 1 ? iw / 2 : (i * iw) / (points.length - 1));
  const y = (v: number) => M.top + ih - (Math.max(v, 0) / top) * ih;
  const every = labelEvery(points.length, width);
  const empty = points.every(p => p.gross === 0 && p.commission === 0);

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = points.length <= 1 ? 0 : Math.round(((px - M.left) / iw) * (points.length - 1));
    setHover(Math.min(Math.max(i, 0), points.length - 1));
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Metrics shown">
          {(Object.keys(SERIES) as Metric[]).map(m => (
            <button
              key={m}
              type="button"
              aria-pressed={on[m]}
              onClick={() => setOn(s => ({ ...s, [m]: !s[m] }))}
              className={`h-8 px-2.5 inline-flex items-center gap-2 rounded-md border text-[12px] font-bold ${
                on[m] ? "border-ink-300 bg-white text-ink-900" : "border-ink-200 bg-ink-50 text-ink-400 line-through"
              }`}
            >
              <Swatch color={on[m] ? SERIES[m].color : "var(--tk-ink-300)"} />
              {SERIES[m].label}
            </button>
          ))}
        </div>
        {grainHrefs && (
        <div className="inline-flex rounded-md border border-ink-200 overflow-hidden" role="group" aria-label="Group by">
          {(["day", "week", "month"] as SalesGrain[]).map(g => (
            <Link
              key={g}
              href={grainHrefs[g]}
              scroll={false}
              className={`h-8 px-3 inline-flex items-center text-[12px] font-bold capitalize ${
                grain === g ? "bg-navy-800 text-white" : "bg-white text-ink-700 hover:bg-ink-100"
              }`}
            >
              {g}
            </Link>
          ))}
        </div>
        )}
      </div>

      <div ref={ref} className="relative w-full" onMouseLeave={() => setHover(null)}>
        {empty && (
          <div className="absolute inset-0 grid place-items-center text-sm text-ink-500 pointer-events-none">
            No sales found for this period
          </div>
        )}
        <svg width={width} height={H} role="img" aria-label={`Sales by ${grain}: ${active.map(m => SERIES[m].label).join(", ")}`}>
          {ticks.map(t => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke="var(--tk-ink-100)" />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-500 text-[11px] tabular-nums">
                {compactMoney(t)}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            i % every === 0 ? (
              <text key={p.bucket} x={x(i)} y={H - 8} textAnchor="middle" className="fill-ink-500 text-[11px]">
                {bucketLabel(p.bucket, grain)}
              </text>
            ) : null
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + ih} stroke="var(--tk-ink-300)" />}
          {active.map(m => (
            <g key={m}>
              <polyline
                fill="none"
                stroke={SERIES[m].color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={points.map((p, i) => `${x(i)},${y(p[m])}`).join(" ")}
              />
              {(points.length <= 1 || hover !== null) &&
                points.map((p, i) =>
                  points.length <= 1 || i === hover ? (
                    <circle key={i} cx={x(i)} cy={y(p[m])} r={4} fill={SERIES[m].color} stroke="#fff" strokeWidth={2} />
                  ) : null
                )}
            </g>
          ))}
          <rect x={M.left} y={M.top} width={iw} height={ih} fill="transparent" onMouseMove={onMove} />
        </svg>
        {hover !== null && points[hover] && (
          <Tooltip x={x(hover)} width={width}>
            <div className="font-bold text-ink-900 mb-1">
              {grain === "week" ? "Week of " : ""}
              {bucketLabel(points[hover].bucket, grain)}
            </div>
            {active.map(m => (
              <div key={m} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-ink-600">
                  <Swatch color={SERIES[m].color} />
                  {SERIES[m].label}
                </span>
                <span className="font-semibold tabular-nums text-ink-900">{money(points[hover][m])}</span>
              </div>
            ))}
            <div className="flex justify-between text-ink-500 mt-1">
              <span>Orders</span>
              <span className="tabular-nums">{points[hover].orders}</span>
            </div>
          </Tooltip>
        )}
      </div>
      <TableView
        caption="Sales trend"
        head={["Period", "Gross sales", "Net sales", "Platform commission", "Orders"]}
        rows={points.map(p => [bucketLabel(p.bucket, grain), money(p.gross), money(p.net), money(p.commission), String(p.orders)])}
      />
    </div>
  );
}

export function ChannelSplitChart({
  points,
  grain,
  b2c,
  b2b
}: {
  points: TrendPoint[];
  grain: SalesGrain;
  b2c: number;
  b2b: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const total = b2c + b2b;
  const ticks = niceScale(Math.max(0, ...points.map(p => p.b2c + p.b2b)));
  const top = ticks[ticks.length - 1] || 1;
  const iw = width - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const slot = points.length ? iw / points.length : iw;
  const bw = Math.max(2, Math.min(36, slot * 0.6));
  const y = (v: number) => M.top + ih - (v / top) * ih;
  const every = labelEvery(points.length, width);
  const share = useMemo(() => (total ? Math.round((b2c / total) * 100) : 0), [b2c, total]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-3 text-[12px]">
        {(["b2c", "b2b"] as const).map(k => (
          <span key={k} className="inline-flex items-center gap-2">
            <Swatch color={CHANNEL[k].color} />
            <span className="font-bold text-ink-900">{CHANNEL[k].label}</span>
            <span className="tabular-nums text-ink-600">
              {money(k === "b2c" ? b2c : b2b)}
              {total > 0 && ` · ${k === "b2c" ? share : 100 - share}%`}
            </span>
          </span>
        ))}
      </div>
      {total > 0 && (
        <div className="flex h-2 rounded-pill overflow-hidden gap-[2px] mb-4" aria-hidden>
          {b2c > 0 && <span style={{ width: `${(b2c / total) * 100}%`, background: CHANNEL.b2c.color }} />}
          {b2b > 0 && <span style={{ width: `${(b2b / total) * 100}%`, background: CHANNEL.b2b.color }} />}
        </div>
      )}
      <div ref={ref} className="relative w-full" onMouseLeave={() => setHover(null)}>
        {total === 0 && (
          <div className="absolute inset-0 grid place-items-center text-sm text-ink-500 pointer-events-none">No sales found for this period</div>
        )}
        <svg width={width} height={H} role="img" aria-label={`B2C and B2B gross sales by ${grain}`}>
          {ticks.map(t => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke="var(--tk-ink-100)" />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-500 text-[11px] tabular-nums">
                {compactMoney(t)}
              </text>
            </g>
          ))}
          {points.map((p, i) => {
            const cx = M.left + slot * i + slot / 2;
            const hc = (p.b2c / top) * ih;
            const hb = (p.b2b / top) * ih;
            const gap = p.b2c > 0 && p.b2b > 0 ? 2 : 0;
            return (
              <g key={p.bucket} onMouseEnter={() => setHover(i)}>
                <rect x={M.left + slot * i} y={M.top} width={slot} height={ih} fill={hover === i ? "var(--tk-ink-50)" : "transparent"} />
                {p.b2c > 0 && <rect x={cx - bw / 2} y={M.top + ih - hc} width={bw} height={hc} rx={Math.min(4, bw / 2)} fill={CHANNEL.b2c.color} />}
                {p.b2b > 0 && (
                  <rect x={cx - bw / 2} y={M.top + ih - hc - hb - gap} width={bw} height={Math.max(hb, 1)} rx={Math.min(4, bw / 2)} fill={CHANNEL.b2b.color} />
                )}
                {i % every === 0 && (
                  <text x={cx} y={H - 8} textAnchor="middle" className="fill-ink-500 text-[11px]">
                    {bucketLabel(p.bucket, grain)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hover !== null && points[hover] && (
          <Tooltip x={M.left + slot * hover + slot / 2} width={width}>
            <div className="font-bold text-ink-900 mb-1">
              {grain === "week" ? "Week of " : ""}
              {bucketLabel(points[hover].bucket, grain)}
            </div>
            {(["b2c", "b2b"] as const).map(k => (
              <div key={k} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-ink-600">
                  <Swatch color={CHANNEL[k].color} />
                  {CHANNEL[k].label}
                </span>
                <span className="font-semibold tabular-nums text-ink-900">{money(points[hover][k])}</span>
              </div>
            ))}
          </Tooltip>
        )}
      </div>
      <TableView
        caption="B2C and B2B sales"
        head={["Period", "B2C gross", "B2B gross"]}
        rows={points.map(p => [bucketLabel(p.bucket, grain), money(p.b2c), money(p.b2b)])}
      />
    </div>
  );
}

/** Every chart's figures as a table, for screen readers and for reading exact values. */
function TableView({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-[12px] font-bold text-ink-600 hover:text-ink-900 w-fit">Show as table</summary>
      <div className="mt-2 max-h-64 overflow-auto border border-ink-200 rounded-lg">
        <table className="w-full text-[12px]">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-ink-100 text-ink-600 sticky top-0">
            <tr>
              {head.map((h, i) => (
                <th key={h} className={`px-3 py-2 ${i ? "text-right" : "text-left"}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map(r => (
              <tr key={r[0]}>
                {r.map((c, i) => (
                  <td key={i} className={`px-3 py-1.5 tabular-nums ${i ? "text-right" : ""}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
