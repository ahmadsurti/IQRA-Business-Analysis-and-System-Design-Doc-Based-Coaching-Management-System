import type { StudentResult } from '@iqra/shared';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { cn, pluralize } from '@/lib/format';
import {
  describeSeries,
  formatPercent,
  sparklineCoords,
  summarize,
  trendText,
} from './resultsView';

const W = 132;
const H = 44;

/** Tiny line of the last few percentages. The same numbers are in its text alternative. */
function Sparkline({ series }: { series: number[] }) {
  const coords = sparklineCoords(series, W, H);
  const last = coords[coords.length - 1];
  return (
    <svg
      role="img"
      aria-label={describeSeries(series)}
      viewBox={`0 0 ${W} ${H}`}
      className="h-11 w-33 shrink-0 text-navy-500"
    >
      <polyline
        points={coords.map((c) => c.join(',')).join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {last ? (
        <circle
          cx={last[0]}
          cy={last[1]}
          r={4.5}
          className="fill-marigold-500 stroke-white"
          strokeWidth={2}
        />
      ) : null}
    </svg>
  );
}

/** Average and direction across every published exam, in plain words with a small chart beside them. */
export function ResultsSummary({ results }: { results: StudentResult[] }) {
  const summary = summarize(results);
  if (!summary) return null;
  const { average, delta, series, exams } = summary;
  const Trend = delta === null ? null : delta > 0 ? TrendingUp : delta < 0 ? TrendingDown : Minus;
  return (
    <section
      aria-label="Overall performance"
      className="card card-pad rise flex flex-wrap items-center justify-between gap-x-8 gap-y-4"
    >
      <div>
        <p className="eyebrow">Average</p>
        <p className="num mt-1 text-[2.5rem] font-black leading-none text-navy-900">
          {formatPercent(average)}
        </p>
        <p className="mt-1.5 text-[0.85rem] text-ink-soft">across {pluralize(exams, 'exam')}</p>
      </div>
      {delta !== null && Trend ? (
        <p
          className={cn(
            'flex items-center gap-2 text-[0.95rem] font-bold',
            delta > 0 ? 'text-leaf-700' : delta < 0 ? 'text-pen-700' : 'text-ink-soft',
          )}
        >
          <Trend size={20} aria-hidden /> {trendText(delta)}
        </p>
      ) : null}
      {series.length > 1 ? <Sparkline series={series} /> : null}
    </section>
  );
}
