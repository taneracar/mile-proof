import { useEffect, useMemo, useState } from 'react';
import { httpClient, type ApiClient } from './api/client.ts';
import { demoClient } from './api/demoClient.ts';
import { track } from './analytics.ts';
import { href, usePoll, useRoute } from './hooks.ts';
import { CampaignView } from './views/CampaignView.tsx';
import { DriversView } from './views/DriversView.tsx';
import { CaseStudyView } from './views/CaseStudyView.tsx';
import { AnalyticsPanel } from './components/AnalyticsPanel.tsx';

const apiUrl = import.meta.env.VITE_API_URL as string | undefined;
const opsKey = import.meta.env.VITE_OPS_KEY as string | undefined;

export function App() {
  const [boot, setBoot] = useState<{ done: number; total: number; ready: boolean; info?: string }>({ done: 0, total: 1, ready: Boolean(apiUrl) });
  const [tick, setTick] = useState(0);
  const client: ApiClient = useMemo(
    () =>
      apiUrl
        ? httpClient(apiUrl, opsKey)
        : demoClient({
            onProgress: (done, total) => setBoot((b) => ({ ...b, done, total })),
            onReady: ({ pings, ms }) => setBoot({ done: 1, total: 1, ready: true, info: `${pings.toLocaleString('en-US')} pings loaded into Postgres in your browser in ${(ms / 1000).toFixed(1)} s` }),
            onTick: () => setTick((t) => t + 1),
          }),
    [],
  );
  const route = useRoute();
  const campaigns = usePoll(() => client.listCampaigns(), [boot.ready], 15_000);

  useEffect(() => {
    if (boot.ready) track('dashboard_loaded', { source: client.source });
  }, [boot.ready, client.source]);

  const list = campaigns.data ?? [];
  const live = list.find((c) => c.state === 'live') ?? list[0];
  const ended = list.find((c) => c.state === 'ended') ?? list[0];

  return (
    <div className="min-h-dvh">
      <header className="no-print sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <a href={href({ page: 'campaign', id: null })} className="flex items-center gap-2 font-semibold tracking-tight">
            <span aria-hidden className="grid size-7 place-items-center rounded-lg bg-ink">
              <span className="size-2.5 rounded-full bg-lime" />
            </span>
            Mile Proof
          </a>
          <nav aria-label="Main" className="flex gap-1 text-sm">
            <NavLink active={route.page === 'campaign'} to={href({ page: 'campaign', id: route.page === 'campaign' ? route.id : null })}>
              Campaigns
            </NavLink>
            <NavLink active={route.page === 'drivers'} to={href({ page: 'drivers' })}>
              Drivers
            </NavLink>
            <NavLink active={route.page === 'case'} to={href({ page: 'case', id: route.page === 'case' ? route.id : null })}>
              Case studies
            </NavLink>
          </nav>
          <p className="ml-auto text-xs text-muted" title={boot.info}>
            {client.source === 'demo' ? 'Demo data · Postgres running in your browser' : `API · ${apiUrl}`}
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
        {!boot.ready ? (
          <Boot done={boot.done} total={boot.total} />
        ) : campaigns.error && !campaigns.data ? (
          <p role="alert" className="rounded-xl border border-bad/30 bg-white p-4 text-bad">
            Could not load campaigns: {campaigns.error.message}
          </p>
        ) : !campaigns.data ? (
          <p className="text-muted">Loading…</p>
        ) : route.page === 'drivers' ? (
          <DriversView client={client} campaigns={list} />
        ) : route.page === 'case' ? (
          <CaseStudyView client={client} campaigns={list} campaignId={route.id ?? ended?.id ?? null} />
        ) : (
          <CampaignView client={client} campaigns={list} campaignId={route.id ?? live?.id ?? null} tick={tick} />
        )}
      </main>
      <AnalyticsPanel />
    </div>
  );
}

function NavLink({ to, active, children }: { to: string; active: boolean; children: React.ReactNode }) {
  return (
    <a href={to} aria-current={active ? 'page' : undefined} className={`rounded-full px-3 py-1.5 transition ${active ? 'bg-ink text-white' : 'text-muted hover:bg-black/5 hover:text-ink'}`}>
      {children}
    </a>
  );
}

function Boot({ done, total }: { done: number; total: number }) {
  const pct = Math.round((done / Math.max(1, total)) * 100);
  return (
    <div className="mx-auto mt-24 max-w-md text-center">
      <h1 className="text-xl font-semibold">Starting the demo backend</h1>
      <p className="mt-2 text-sm text-muted">Postgres (PGlite) is loading in a Web Worker, running the migrations and driving 14 cars around Los Angeles for a week.</p>
      <div className="mt-6 h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Loading demo data">
        <div className="h-full bg-ink transition-all" style={{ width: `${Math.max(4, pct)}%` }} />
      </div>
    </div>
  );
}
