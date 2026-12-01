import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Card, SegmentedTabs } from './core';

/**
 * Admin charts — single-series by design (the card title names the series, so no legend box).
 * Series color: validated brand violet on the card surface (see dataviz checks):
 *   node validate_palette.js "#8B5CFF" --mode dark --surface "#141128" → all checks pass.
 */
export const SERIES = '#8B5CFF';
const SURFACE = '#141128';
const GRID = '#241F42';
const AXIS_TEXT = 'var(--text-3)';

export interface Point {
  label: string; // ISO day
  value: number;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Clean axis ticks: 0, then round steps covering the max. Every series here counts whole things, so steps are at least 1. */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && Number.isInteger(s)) ?? Math.ceil(raw));
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function tickLabel(v: number, max: number, fmt?: (n: number) => string): string {
  if (fmt) return fmt(v);
  if (max >= 10_000) return v >= 1e6 ? `${v / 1e6}M` : v >= 1e3 ? `${v / 1e3}K` : String(v);
  return v.toLocaleString('en-US');
}

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

function Tooltip({ x, y, value, label, width }: { x: number; y: number; value: string; label: string; width: number }) {
  const left = Math.min(Math.max(8, x - 70), width - 148);
  return (
    <div className="a-tip" style={{ left, top: Math.max(0, y - 64) }} role="status">
      <div className="a-tip-row">
        <span className="a-tip-key" style={{ background: SERIES }} />
        <b>{value}</b>
      </div>
      <div className="a-tip-label">{label}</div>
    </div>
  );
}

const PAD = { l: 44, r: 16, t: 18, b: 26 };

export function ColumnChart({ data, format, axis, height = 190 }: { data: Point[]; format: (n: number) => string; axis?: (n: number) => string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const plotW = Math.max(10, width - PAD.l - PAD.r);
  const plotH = height - PAD.t - PAD.b;
  const slot = plotW / Math.max(1, data.length);
  const barW = Math.max(2, Math.min(24, slot - 2)); // capped, and always a 2px gap between bars
  const y = (v: number) => PAD.t + plotH - (v / top) * plotH;
  const base = PAD.t + plotH;
  const maxIdx = data.reduce((best, d, i) => (d.value > data[best].value ? i : best), 0);
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(plotW / 64))));
  return (
    <div className="a-chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label="Column chart">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} shapeRendering="crispEdges" />
            <text x={PAD.l - 8} y={y(t)} textAnchor="end" dominantBaseline="central" className="a-axis-text" fill={AXIS_TEXT}>
              {tickLabel(t, top, axis)}
            </text>
          </g>
        ))}
        {max <= 0 && (
          <text x={PAD.l + plotW / 2} y={PAD.t + plotH / 2} textAnchor="middle" dominantBaseline="central" className="a-empty-text">
            Nothing in this range yet
          </text>
        )}
        {data.map((d, i) => {
          const cx = PAD.l + slot * i + slot / 2;
          const x0 = cx - barW / 2;
          const h = base - y(d.value);
          const r = Math.min(4, h, barW / 2);
          const path =
            d.value > 0
              ? `M${x0},${base} L${x0},${base - h + r} Q${x0},${base - h} ${x0 + r},${base - h} L${x0 + barW - r},${base - h} Q${x0 + barW},${base - h} ${x0 + barW},${base - h + r} L${x0 + barW},${base} Z`
              : '';
          const active = hover === i;
          return (
            <g
              key={d.label}
              tabIndex={0}
              aria-label={`${dayLabel(d.label)}: ${format(d.value)}`}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover((h2) => (h2 === i ? null : h2))}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              className="a-col"
            >
              <rect x={PAD.l + slot * i} y={PAD.t} width={slot} height={plotH} fill="transparent" />
              {path && <path d={path} fill={SERIES} opacity={hover === null || active ? 1 : 0.55} className={active ? 'lift' : ''} />}
              {i % every === 0 && (
                <text x={cx} y={height - 8} textAnchor="middle" className="a-axis-text" fill={AXIS_TEXT}>
                  {dayLabel(d.label)}
                </text>
              )}
            </g>
          );
        })}
        {max > 0 && hover === null && (
          <text x={PAD.l + slot * maxIdx + slot / 2} y={y(data[maxIdx].value) - 6} textAnchor="middle" className="a-value-text">
            {format(data[maxIdx].value)}
          </text>
        )}
      </svg>
      {hover !== null && data[hover] && <Tooltip x={PAD.l + slot * hover + slot / 2} y={y(data[hover].value)} value={format(data[hover].value)} label={dayLabel(data[hover].label)} width={width} />}
    </div>
  );
}

export function LineChart({ data, format, axis, height = 190 }: { data: Point[]; format: (n: number) => string; axis?: (n: number) => string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const plotW = Math.max(10, width - PAD.l - PAD.r - 30);
  const plotH = height - PAD.t - PAD.b;
  const n = Math.max(1, data.length - 1);
  const x = (i: number) => PAD.l + (i / n) * plotW;
  const y = (v: number) => PAD.t + plotH - (v / top) * plotH;
  const pts = data.map((d, i) => `${x(i).toFixed(1)},${y(d.value).toFixed(1)}`);
  const line = pts.length ? `M${pts.join(' L')}` : '';
  const area = pts.length ? `${line} L${x(data.length - 1)},${PAD.t + plotH} L${x(0)},${PAD.t + plotH} Z` : '';
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(plotW / 64))));
  const last = data.length - 1;
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    setHover(Math.max(0, Math.min(last, Math.round(rel * n))));
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? last) - 1));
    if (e.key === 'ArrowRight') setHover((h) => Math.min(last, (h ?? last) + 1));
  };
  const h = hover;
  return (
    <div className="a-chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label="Line chart" tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} shapeRendering="crispEdges" />
            <text x={PAD.l - 8} y={y(t)} textAnchor="end" dominantBaseline="central" className="a-axis-text" fill={AXIS_TEXT}>
              {tickLabel(t, top, axis)}
            </text>
          </g>
        ))}
        {max <= 0 && (
          <text x={PAD.l + plotW / 2} y={PAD.t + plotH / 2} textAnchor="middle" dominantBaseline="central" className="a-empty-text">
            Nothing in this range yet
          </text>
        )}
        {data.map((d, i) =>
          i % every === 0 ? (
            <text key={d.label} x={x(i)} y={height - 8} textAnchor="middle" className="a-axis-text" fill={AXIS_TEXT}>
              {dayLabel(d.label)}
            </text>
          ) : null,
        )}
        <path d={area} fill={SERIES} opacity={0.1} />
        <path d={line} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {h !== null && <line x1={x(h)} x2={x(h)} y1={PAD.t} y2={PAD.t + plotH} stroke="var(--text-3)" strokeWidth={1} shapeRendering="crispEdges" />}
        {data.length > 0 && (
          <>
            <circle cx={x(h ?? last)} cy={y(data[h ?? last].value)} r={6} fill={SURFACE} />
            <circle cx={x(h ?? last)} cy={y(data[h ?? last].value)} r={4} fill={SERIES} />
          </>
        )}
        {data.length > 0 && h === null && (
          <text x={x(last) + 9} y={y(data[last].value)} dominantBaseline="central" className="a-value-text">
            {format(data[last].value)}
          </text>
        )}
        <rect x={PAD.l} y={PAD.t} width={plotW} height={plotH} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
      </svg>
      {h !== null && data[h] && <Tooltip x={x(h)} y={y(data[h].value)} value={format(data[h].value)} label={dayLabel(data[h].label)} width={width} />}
    </div>
  );
}

/** Ranked horizontal bars (largest first), one hue, value at the tip. */
export function BarList({ rows, format }: { rows: { key: string; label: ReactNode; value: number; sub?: string }[]; format: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="dim a-empty-line">No data yet</p>;
  return (
    <div className="a-barlist">
      {rows.map((r) => (
        <div key={r.key} className="a-barlist-row" tabIndex={0} aria-label={`${typeof r.label === 'string' ? r.label : r.key}: ${format(r.value)}`}>
          <span className="a-barlist-label">
            {r.label}
            {r.sub && <span className="dim"> · {r.sub}</span>}
          </span>
          <span className="a-barlist-track">
            <span className="a-barlist-bar" style={{ width: `${(r.value / max) * 100}%`, background: SERIES }} />
            <span className="a-barlist-value">{format(r.value)}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Chart card with the chart / table-view toggle every chart needs. */
export function ChartCard({ title, sub, data, kind, format, axis, loading }: { title: string; sub?: string; data: Point[]; kind: 'line' | 'column'; format: (n: number) => string; axis?: (n: number) => string; loading?: boolean }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const total = data.reduce((s, d) => s + d.value, 0);
  useEffect(() => setView((v) => v), [data]);
  return (
    <Card
      title={title}
      sub={sub ?? `${format(total)} total`}
      actions={
        <SegmentedTabs
          value={view}
          onChange={setView}
          options={[
            { value: 'chart', label: 'Chart' },
            { value: 'table', label: 'Table' },
          ]}
        />
      }
      className={`a-chart-card ${loading ? 'refetching' : ''}`}
    >
      {view === 'chart' ? (
        kind === 'line' ? (
          <LineChart data={data} format={format} axis={axis} />
        ) : (
          <ColumnChart data={data} format={format} axis={axis} />
        )
      ) : (
        <div className="a-chart-table scroll">
          <table className="a-table compact">
            <thead>
              <tr>
                <th>Day</th>
                <th style={{ textAlign: 'right' }}>{title}</th>
              </tr>
            </thead>
            <tbody>
              {[...data].reverse().map((d) => (
                <tr key={d.label}>
                  <td>{dayLabel(d.label)}</td>
                  <td style={{ textAlign: 'right' }} className="tabular">
                    {format(d.value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
