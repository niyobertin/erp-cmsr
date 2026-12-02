import { useId } from 'react';

type Point = { x: number; y: number };

const W = 640;
const H = 236;
const PAD = { top: 10, right: 14, bottom: 28, left: 44 };
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** Rounded axis maximum and 5 equal steps (e.g. max 8.9M -> 0, 2M … 10M). */
function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1, 2, 3, 4, 5];
  const rough = max / 5;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * magnitude >= rough) ?? 10) * magnitude;
  return Array.from({ length: 6 }, (_, i) => i * step);
}

/** Smooth path through the points (Catmull-Rom spline as cubic Béziers). */
function smoothPath(points: Point[], floor: number): string {
  if (points.length === 0) return '';
  const [first] = points as [Point, ...Point[]];
  let d = `M${first.x},${first.y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = Math.min(floor, p1.y + (p2.y - p0.y) / 6);
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = Math.min(floor, p2.y - (p3.y - p1.y) / 6);
    d += ` C${c1x},${c1y} ${c2x},${c2y} ${p2.x},${p2.y}`;
  }
  return d;
}

export type ChartSeries = { label: string; color: string; values: readonly number[] };

/**
 * Area line chart. Values (RWF, used only for drawing) are spread evenly across the width;
 * x labels are spread evenly too.
 */
export function PerformanceChart({
  series,
  xLabels,
  label,
}: {
  series: ChartSeries[];
  xLabels: string[];
  label: string;
}) {
  const id = useId().replace(/:/g, '');
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const ticks = niceTicks(Math.max(0, ...series.flatMap((s) => s.values)));
  const yMax = ticks[ticks.length - 1] ?? 1;
  const yPos = (v: number) => PAD.top + innerH - (v / yMax) * innerH;
  const showDots = (series[0]?.values.length ?? 0) <= 16;
  const bottom = PAD.top + innerH;

  const lines = series.map((s) => {
    const step = innerW / Math.max(1, s.values.length - 1);
    const points = s.values.map((v, i) => ({ x: PAD.left + i * step, y: yPos(v) }));
    const line = smoothPath(points, bottom);
    const last = points[points.length - 1];
    const area = last ? `${line} L${last.x},${bottom} L${PAD.left},${bottom} Z` : '';
    return { ...s, points, line, area };
  });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
      <defs>
        {lines.map((s, i) => (
          <linearGradient key={s.label} id={`${id}-g${i}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={s.color} stopOpacity={0.28} />
            <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
          </linearGradient>
        ))}
      </defs>

      {ticks.map((t) => (
        <g key={t}>
          <line
            x1={PAD.left}
            x2={W - PAD.right}
            y1={yPos(t)}
            y2={yPos(t)}
            stroke="#e2e8f0"
            strokeDasharray={t === 0 ? undefined : '3 4'}
          />
          <text
            x={PAD.left - 10}
            y={yPos(t)}
            textAnchor="end"
            dominantBaseline="middle"
            className="fill-slate-500 text-[11px]"
          >
            {compact.format(t)}
          </text>
        </g>
      ))}

      {xLabels.map((l, i) => (
        <text
          key={l}
          x={PAD.left + (i * innerW) / Math.max(1, xLabels.length - 1)}
          y={H - 8}
          textAnchor={i === 0 ? 'start' : i === xLabels.length - 1 ? 'end' : 'middle'}
          className="fill-slate-500 text-[11px]"
        >
          {l}
        </text>
      ))}

      {lines.map((s, i) => (
        <path key={`a-${s.label}`} d={s.area} fill={`url(#${id}-g${i})`} />
      ))}
      {lines.map((s) => (
        <g key={`l-${s.label}`}>
          <path d={s.line} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinecap="round" />
          {showDots &&
            s.points.map((p) => (
              <circle
                key={`${p.x}-${p.y}`}
                cx={p.x}
                cy={p.y}
                r={3.5}
                fill="#fff"
                stroke={s.color}
                strokeWidth={2}
              />
            ))}
        </g>
      ))}
    </svg>
  );
}
