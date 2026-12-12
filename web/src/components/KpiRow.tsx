import type { CampaignSummary } from '@mile-proof/core';
import { fmt } from '../format.ts';
import { LiveDot } from './ui.tsx';

/** Share of the flight that has elapsed, 0..1. */
export function elapsedShare(startsAt: string, endsAt: string, now: number): number {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  return Math.min(1, Math.max(0, (now - start) / (end - start)));
}

/** Impressions at the end of the flight if the pace so far holds. */
export function projectedImpressions(impressions: number, startsAt: string, endsAt: string, now: number): number {
  const share = elapsedShare(startsAt, endsAt, now);
  return share > 0 ? impressions / share : 0;
}

export function KpiRow({ summary, now }: { summary: CampaignSummary; now: number }) {
  const { totals: t, campaign: c } = summary;
  const goalShare = t.impressions / c.impressionGoal;
  const share = elapsedShare(c.startsAt, c.endsAt, now);
  const ended = share >= 1;
  const projected = projectedImpressions(t.impressions, c.startsAt, c.endsAt, now);
  const spent = c.budgetCents * share;
  const cpm = t.impressions > 0 ? spent / (t.impressions / 1000) : null;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Kpi label="Verified impressions" value={fmt.int(t.impressions)}>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Progress to impression goal" aria-valuenow={Math.round(goalShare * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-lime-deep" style={{ width: `${Math.min(100, goalShare * 100)}%` }} />
        </div>
        <p className="mt-2 text-xs text-muted">
          {fmt.pct(goalShare)} of {fmt.compact(c.impressionGoal)} goal
          {!ended && projected > 0 && <> · on pace for {fmt.compact(projected)}</>}
        </p>
      </Kpi>
      <Kpi label="Miles driven" value={fmt.int(t.miles)}>
        <p className="mt-2 text-xs text-muted">
          {fmt.pct(t.impressions ? t.movingImpressions / t.impressions : 0)} of impressions while moving
        </p>
      </Kpi>
      <Kpi label={ended ? 'Vehicles' : 'On the road now'} value={ended ? String(t.vehicles) : `${t.liveVehicles} of ${t.vehicles}`}>
        <p className="mt-2 text-xs text-muted">{ended ? 'Flight finished' : <LiveDot live={t.liveVehicles > 0} label="pinged in the last 5 min" />}</p>
      </Kpi>
      <Kpi label={ended ? 'Cost per 1,000' : 'Cost per 1,000 so far'} value={cpm === null ? 'n/a' : fmt.usd(cpm)}>
        <p className="mt-2 text-xs text-muted">
          {fmt.usd(spent)} of {fmt.usd(c.budgetCents)} budget
        </p>
      </Kpi>
    </div>
  );
}

function Kpi({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-card p-4">
      <p className="text-xs font-medium uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-1 text-[28px] leading-tight font-semibold tracking-tight" aria-live="polite">
        {value}
      </p>
      {children}
    </div>
  );
}
