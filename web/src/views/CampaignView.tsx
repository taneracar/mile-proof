import { useEffect } from 'react';
import type { CampaignListItem } from '@mile-proof/core';
import type { ApiClient } from '../api/client.ts';
import { flag, track } from '../analytics.ts';
import { fmt } from '../format.ts';
import { href, useNow, usePoll } from '../hooks.ts';
import { Card, StatePill } from '../components/ui.tsx';
import { KpiRow } from '../components/KpiRow.tsx';
import { MapView } from '../components/MapView.tsx';
import { HourlyChart, HourOfDayChart } from '../components/Charts.tsx';
import { QualityPanel } from '../components/QualityPanel.tsx';
import { VehicleList } from '../components/VehicleList.tsx';

export function CampaignView({ client, campaigns, campaignId, tick }: { client: ApiClient; campaigns: CampaignListItem[]; campaignId: string | null; tick: number }) {
  const id = campaignId ?? campaigns[0]?.id ?? '';
  const meta = campaigns.find((c) => c.id === id);
  const isLive = meta?.state === 'live';
  const summary = usePoll(() => client.summary(id), [id, client], isLive ? 3000 : undefined);
  const tracks = usePoll(() => (isLive && flag('live-trails') ? client.tracks(id, 30) : Promise.resolve([])), [id, client, isLive], isLive ? 3000 : undefined);
  const cells = usePoll(() => client.cells(id), [id, client], isLive ? 15_000 : undefined);
  const now = useNow(isLive ? 3000 : 60_000);
  void tick;

  useEffect(() => {
    if (id) track('campaign_viewed', { campaign_id: id, state: meta?.state });
  }, [id, meta?.state]);

  if (!meta) return <p className="text-muted">No campaign with id “{id}”.</p>;
  const s = summary.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-muted">
            <span>{meta.brand}</span>
            <StatePill state={meta.state} />
          </div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">{meta.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {meta.market} · {fmt.date(meta.startsAt)} to {fmt.date(meta.endsAt)}
          </p>
        </div>
        <nav aria-label="Campaigns" className="no-print flex flex-wrap gap-2">
          {campaigns.map((c) => (
            <a
              key={c.id}
              href={href({ page: 'campaign', id: c.id })}
              aria-current={c.id === id ? 'page' : undefined}
              className={`rounded-xl border px-3 py-2 text-left text-sm transition ${c.id === id ? 'border-ink bg-white' : 'border-line hover:border-ink/40'}`}
            >
              <span className="block font-medium">{c.brand}</span>
              <span className="block text-xs text-muted">
                {c.name} · {c.state}
              </span>
            </a>
          ))}
          {meta.state === 'ended' && (
            <a href={href({ page: 'case', id })} className="self-center rounded-full bg-ink px-3.5 py-2 text-sm font-medium text-white">
              Case study
            </a>
          )}
        </nav>
      </div>

      {summary.error && !s && (
        <p role="alert" className="text-bad">
          {summary.error.message}
        </p>
      )}
      {s && <KpiRow summary={s} now={now} />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card
          title="Where it was seen"
          aside={<span className="text-xs text-muted">{isLive ? 'Heat: all impressions · trails: last 30 min' : 'Heat: all impressions'}</span>}
          className="overflow-hidden"
        >
          <MapView cells={cells.data ?? []} tracks={tracks.data ?? []} />
        </Card>
        <Card title={`Vehicles${s ? ` · ${s.totals.vehicles}` : ''}`}>{s ? <VehicleList vehicles={s.vehicles} now={now} /> : <Skeleton rows={6} />}</Card>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_340px]">
        <Card title="Impressions by hour" aside={<span className="text-xs text-muted">Pacific time</span>}>
          {s ? <HourlyChart hourly={s.hourly} /> : <Skeleton rows={4} />}
        </Card>
        <Card title="Best time of day" aside={s?.bestHour != null ? <span className="text-xs text-muted">Peak {s.bestHour % 12 || 12}{s.bestHour < 12 ? 'am' : 'pm'}</span> : null}>
          {s ? <HourOfDayChart values={s.hourOfDay} best={s.bestHour} /> : <Skeleton rows={4} />}
        </Card>
        <Card title="Checked before counting">{s ? <QualityPanel quality={s.quality} pings={s.totals.pings} /> : <Skeleton rows={4} />}</Card>
      </div>
    </div>
  );
}

function Skeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-2" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-5 animate-pulse rounded bg-line/60" />
      ))}
    </div>
  );
}
