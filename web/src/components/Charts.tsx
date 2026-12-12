import { useState } from 'react';
import { fmt } from '../format.ts';

const laHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric' });
const laDay = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short' });

/** Last 72 hours of impressions, one bar per hour, gaps filled with zero. */
export function HourlyChart({ hourly }: { hourly: { hour: string; impressions: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!hourly.length) return <p className="text-sm text-muted">No data yet.</p>;
  const last = Date.parse(hourly[hourly.length - 1]!.hour);
  const byHour = new Map(hourly.map((h) => [Date.parse(h.hour), h.impressions]));
  const bars = Array.from({ length: 72 }, (_, i) => {
    const t = last - (71 - i) * 3_600_000;
    return { t, v: byHour.get(t) ?? 0 };
  });
  const max = Math.max(1, ...bars.map((b) => b.v));
  const W = 720;
  const H = 150;
  const bw = W / bars.length;
  const shown = hover === null ? null : bars[hover]!;
  return (
    <figure>
      <p className="h-5 text-xs text-muted" aria-live="polite">
        {shown ? `${laDay.format(shown.t)} ${laHour.format(shown.t)}: ${fmt.int(shown.v)} impressions` : `Peak hour ${fmt.int(max)} impressions`}
      </p>
      <svg viewBox={`0 0 ${W} ${H + 18}`} className="mt-1 w-full" role="img" aria-label={`Impressions per hour over the last 72 hours, peak ${fmt.int(max)}`} onMouseLeave={() => setHover(null)}>
        {bars.map((b, i) => {
          const h = (b.v / max) * H;
          const midnight = laHour.format(b.t) === '12 AM';
          return (
            <g key={b.t} onMouseEnter={() => setHover(i)}>
              <rect x={i * bw} y={0} width={bw} height={H} fill="transparent" />
              <rect x={i * bw + 1} y={H - h} width={Math.max(1, bw - 2)} height={Math.max(h, b.v ? 1 : 0)} rx={1.5} fill={hover === i ? 'var(--color-ink)' : 'var(--color-lime-deep)'} opacity={hover === null || hover === i ? 1 : 0.55} />
              {midnight && (
                <>
                  <line x1={i * bw} x2={i * bw} y1={0} y2={H} stroke="var(--color-line)" />
                  <text x={i * bw + 3} y={H + 14} fontSize="11" fill="var(--color-muted)">
                    {laDay.format(b.t)}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

export function HourOfDayChart({ values, best }: { values: number[]; best: number | null }) {
  const max = Math.max(1, ...values);
  const W = 480;
  const H = 150;
  const bw = W / 24;
  return (
    <figure>
      <p className="h-5 text-xs text-muted">Share of all impressions by hour</p>
      <svg viewBox={`0 0 ${W} ${H + 18}`} className="mt-1 w-full" role="img" aria-label={`Impressions by hour of day; best hour ${best ?? 'n/a'}`}>
        {values.map((v, h) => {
          const bh = (v / max) * H;
          return (
            <g key={h}>
              <title>{`${h % 12 || 12}${h < 12 ? 'am' : 'pm'}: ${fmt.int(v)}`}</title>
              <rect x={h * bw + 2} y={H - bh} width={bw - 4} height={bh} rx={2} fill={h === best ? 'var(--color-lime)' : 'var(--color-ink)'} stroke={h === best ? 'var(--color-ink)' : 'none'} opacity={h === best ? 1 : 0.18 + 0.6 * (v / max)} />
              {h % 6 === 0 && (
                <text x={h * bw + 2} y={H + 14} fontSize="11" fill="var(--color-muted)">
                  {h === 0 ? '12am' : h === 12 ? '12pm' : h < 12 ? `${h}am` : `${h - 12}pm`}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
