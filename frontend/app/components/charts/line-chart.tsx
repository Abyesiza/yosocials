"use client";

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "../ui/cn";

export interface Series {
  /** Stable key: colour follows the series, never its rank. */
  key: string;
  label: string;
  /** One value per point in `dates`; null where there's no reading. */
  values: (number | null)[];
  /** Fixed palette slot (1–8). Defaults to the series' position. */
  slot?: number;
}

const compact = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const dayLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A nice round top for the y-axis, so gridlines land on readable numbers. */
function niceMax(max: number) {
  if (max <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(max));
  return Math.ceil(max / step) * step;
}

/**
 * Lines over days: 2px strokes, recessive grid, a crosshair and tooltip on
 * hover or arrow keys, a legend for 2+ series, and a table view.
 */
export function LineChart({ dates, series, height = 220, area = false, label, format = compact, zeroBased = true }: {
  dates: string[];
  series: Series[];
  height?: number;
  /** Soft fill under a single series. */
  area?: boolean;
  /** What the chart shows, for screen readers and the table caption. */
  label: string;
  format?: (n: number) => string;
  /** Follower counts read better from their own minimum than from zero. */
  zeroBased?: boolean;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  // useId contains colons, which url(#…) references can’t take.
  const gradient = `fill${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const pad = { top: 12, right: 12, bottom: 26, left: 44 };
  const w = Math.max(width - pad.left - pad.right, 10);
  const h = height - pad.top - pad.bottom;
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const rawMin = all.length ? Math.min(...all) : 0;
  const rawMax = all.length ? Math.max(...all) : 1;
  const lo = zeroBased ? (rawMin < 0 ? -niceMax(-rawMin) : 0) : Math.max(0, rawMin - (rawMax - rawMin) * 0.15);
  const hi = zeroBased ? niceMax(rawMax) : rawMax + (rawMax - rawMin) * 0.15 || rawMax + 1;
  const x = (i: number) => (dates.length < 2 ? w / 2 : (i / (dates.length - 1)) * w);
  const y = (v: number) => h - ((v - lo) / (hi - lo || 1)) * h;
  const ticks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * i) / 3);
  const color = (s: Series, i: number) => `var(--series-${((s.slot ?? i + 1) - 1) % 8 + 1})`;

  const pathOf = (values: (number | null)[]) =>
    values.reduce((d, v, i) => (v === null ? d : `${d}${d && values[i - 1] !== null && values[i - 1] !== undefined ? "L" : "M"}${x(i)},${y(v)}`), "");

  const onMove = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || dates.length === 0) return;
    const rel = Math.min(Math.max(clientX - rect.left - pad.left, 0), w);
    setHover(Math.round((rel / w) * (dates.length - 1)));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setHover((i) => Math.min(Math.max((i ?? dates.length - 1) + (e.key === "ArrowRight" ? 1 : -1), 0), dates.length - 1));
  };
  const labelEvery = Math.max(1, Math.ceil(dates.length / Math.max(2, Math.floor(w / 72))));

  return (
    <figure className="space-y-3">
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
          {series.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-[3px] w-4 rounded-full" style={{ backgroundColor: color(s, i) }} />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div
        ref={box}
        className="relative touch-pan-y outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
        style={{ height }}
        tabIndex={0}
        role="group"
        aria-label={`${label}. Use the left and right arrow keys to read each day.`}
        onPointerMove={(e) => onMove(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
      >
        {width > 0 && (
          <svg width={width} height={height} className="overflow-visible">
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" style={{ stopColor: "var(--series-1)", stopOpacity: 0.18 }} />
                <stop offset="100%" style={{ stopColor: "var(--series-1)", stopOpacity: 0 }} />
              </linearGradient>
            </defs>
            <g transform={`translate(${pad.left},${pad.top})`}>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={0} x2={w} y1={y(t)} y2={y(t)} className="stroke-border" strokeDasharray={t === lo ? undefined : "2 4"} />
                  <text x={-8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">{format(t)}</text>
                </g>
              ))}
              {/* Every nth day, plus the last; drop the one before the last if they'd touch. */}
              {dates.map((d, i) => (i === dates.length - 1 || (i % labelEvery === 0 && dates.length - 1 - i >= Math.max(2, labelEvery * 0.75))) && (
                <text key={d} x={x(i)} y={h + 18} textAnchor={i === 0 ? "start" : i === dates.length - 1 ? "end" : "middle"} className="fill-muted-foreground text-[11px]">{dayLabel(d)}</text>
              ))}
              {area && series.length === 1 && (
                <path d={`${pathOf(series[0].values)}L${x(dates.length - 1)},${h}L${x(0)},${h}Z`} style={{ fill: `url(#${gradient})` }} />
              )}
              {series.map((s, i) => (
                <path key={s.key} d={pathOf(s.values)} fill="none" style={{ stroke: color(s, i) }} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              ))}
              {hover !== null && (
                <g>
                  <line x1={x(hover)} x2={x(hover)} y1={0} y2={h} className="stroke-muted-foreground/40" />
                  {series.map((s, i) => s.values[hover] !== null && (
                    <circle key={s.key} cx={x(hover)} cy={y(s.values[hover]!)} r={4.5} style={{ fill: color(s, i) }} className="stroke-card" strokeWidth={2} />
                  ))}
                </g>
              )}
            </g>
          </svg>
        )}
        {hover !== null && width > 0 && (
          <div
            aria-live="polite"
            className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-elevated"
            style={{ left: Math.min(Math.max(pad.left + x(hover) + 12, 0), width - 160) }}
          >
            <p className="mb-1 font-semibold text-foreground">{dayLabel(dates[hover])}</p>
            {series.map((s, i) => (
              <p key={s.key} className="flex items-center justify-between gap-3 text-muted-foreground">
                <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color(s, i) }} />{s.label}</span>
                <span className="font-semibold tabular-nums text-foreground">{s.values[hover] === null ? "–" : s.values[hover]!.toLocaleString("en-GB")}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none font-medium hover:text-foreground">View as table</summary>
        <div className="relative mt-2 max-h-56 overflow-auto overscroll-contain rounded-xl border border-border">
          <table className="w-full text-left tabular-nums">
            <caption className="sr-only">{label}</caption>
            <thead className="sticky top-0 bg-muted text-foreground">
              <tr><th className="px-3 py-1.5 font-medium">Day</th>{series.map((s) => <th key={s.key} className="px-3 py-1.5 font-medium">{s.label}</th>)}</tr>
            </thead>
            <tbody>
              {dates.map((d, i) => (
                <tr key={d} className={cn("border-t border-border", i % 2 === 1 && "bg-muted/30")}>
                  <td className="px-3 py-1">{dayLabel(d)}</td>
                  {series.map((s) => <td key={s.key} className="px-3 py-1">{s.values[i] === null ? "–" : s.values[i]!.toLocaleString("en-GB")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
