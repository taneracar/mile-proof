import { useState } from 'react';
import type { CampaignListItem, Driver, DriverStatus } from '@mile-proof/core';
import { ApiError, type ApiClient, type DeviceRow } from '../api/client.ts';
import { track } from '../analytics.ts';
import { fmt } from '../format.ts';
import { usePoll } from '../hooks.ts';
import { Button, Card } from '../components/ui.tsx';
import { DriverPanel } from '../components/DriverPanel.tsx';
import { ApplicantForm } from '../components/ApplicantForm.tsx';

const COLUMNS: { status: DriverStatus; title: string; hint: string }[] = [
  { status: 'applied', title: 'Applied', hint: 'Check the car and approve' },
  { status: 'approved', title: 'Approved', hint: 'Book a wrap appointment' },
  { status: 'wrap_scheduled', title: 'Wrap booked', hint: 'Install the device and go live' },
  { status: 'active', title: 'Driving', hint: 'Earning on a campaign' },
];

export function DriversView({ client, campaigns }: { client: ApiClient; campaigns: CampaignListItem[] }) {
  const drivers = usePoll(() => client.listDrivers(), [client], 10_000);
  const devices = usePoll(() => client.listDevices(), [client], 10_000);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const all = drivers.data ?? [];
  const closed = all.filter((d) => d.status === 'rejected' || d.status === 'offboarded');

  const refresh = async () => {
    await Promise.all([drivers.reload(), devices.reload()]);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Driver onboarding</h1>
          <p className="mt-1 text-sm text-muted">Every step is checked on the server, written to the driver's history, and sends them a push notification.</p>
        </div>
        <Button onClick={() => setAdding(true)}>Add applicant</Button>
      </div>

      {drivers.error && !drivers.data && (
        <p role="alert" className="text-bad">
          {drivers.error.message}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((col) => {
          const items = all.filter((d) => d.status === col.status);
          return (
            <section key={col.status} aria-labelledby={`col-${col.status}`} className="rounded-2xl border border-line bg-white/60 p-3">
              <header className="flex items-baseline justify-between px-1 pb-2">
                <h2 id={`col-${col.status}`} className="text-sm font-semibold">
                  {col.title} <span className="font-normal text-muted">{items.length}</span>
                </h2>
                <span className="text-xs text-muted">{col.hint}</span>
              </header>
              <ul className="space-y-2">
                {items.map((d) => (
                  <li key={d.id}>
                    <DriverCard driver={d} client={client} campaigns={campaigns} devices={devices.data ?? []} onOpen={() => setOpen(d.id)} onChanged={refresh} />
                  </li>
                ))}
                {!items.length && <li className="px-1 py-6 text-center text-xs text-muted">Nobody here</li>}
              </ul>
            </section>
          );
        })}
      </div>

      {closed.length > 0 && (
        <Card title={`Closed · ${closed.length}`}>
          <ul className="flex flex-wrap gap-2 text-sm">
            {closed.map((d) => (
              <li key={d.id}>
                <button className="rounded-full border border-line px-3 py-1 hover:border-ink/40" onClick={() => setOpen(d.id)}>
                  {d.fullName} · {d.status}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {open && <DriverPanel client={client} driverId={open} onClose={() => setOpen(null)} />}
      {adding && (
        <ApplicantForm
          client={client}
          onClose={() => setAdding(false)}
          onCreated={async () => {
            setAdding(false);
            track('applicant_added');
            await refresh();
          }}
        />
      )}
    </div>
  );
}

function DriverCard({ driver: d, client, campaigns, devices, onOpen, onChanged }: { driver: Driver; client: ApiClient; campaigns: CampaignListItem[]; devices: DeviceRow[]; onOpen: () => void; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<null | 'reject' | 'schedule' | 'activate'>(null);
  const [note, setNote] = useState('');
  const [wrapAt, setWrapAt] = useState(() => defaultWrapTime());
  const freeDevices = devices.filter((x) => !x.driverId);
  const liveCampaigns = campaigns.filter((c) => c.state !== 'ended');
  const [deviceId, setDeviceId] = useState('');
  const [campaignId, setCampaignId] = useState(liveCampaigns[0]?.id ?? '');

  async function go(to: DriverStatus, extra: Record<string, string> = {}) {
    setBusy(true);
    setError(null);
    try {
      await client.transition(d.id, { to: to as never, actor: 'ops@demo', expectedStatus: d.status, ...extra });
      track('driver_transitioned', { from: d.status, to });
      setMode(null);
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-xl border border-line bg-white p-3 shadow-[0_1px_0_rgba(0,0,0,0.03)]">
      <button className="block w-full text-left" onClick={onOpen}>
        <p className="font-medium">{d.fullName}</p>
        <p className="text-xs text-muted">
          {d.vehicle.year} {d.vehicle.make} {d.vehicle.model} · applied {fmt.ago(d.createdAt)}
        </p>
        {d.status === 'wrap_scheduled' && d.wrapAt && <p className="mt-1 text-xs">Wrap {fmt.dateTime(d.wrapAt)}</p>}
        {d.status === 'active' && <p className="mt-1 text-xs">{d.deviceId} · {campaigns.find((c) => c.id === d.campaignId)?.brand ?? d.campaignId}</p>}
      </button>

      {mode === null && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {d.status === 'applied' && (
            <>
              <Button disabled={busy} onClick={() => go('approved')}>
                Approve
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setMode('reject')}>
                Reject
              </Button>
            </>
          )}
          {d.status === 'approved' && <Button onClick={() => setMode('schedule')}>Book wrap</Button>}
          {d.status === 'wrap_scheduled' && <Button onClick={() => setMode('activate')}>Go live</Button>}
        </div>
      )}

      {mode === 'reject' && (
        <form className="mt-2 space-y-2" onSubmit={(e) => (e.preventDefault(), go('rejected', { note }))}>
          <label className="block text-xs font-medium">
            Reason (the driver does not see this)
            <input required value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm" />
          </label>
          <FormButtons busy={busy} label="Reject" danger onCancel={() => setMode(null)} />
        </form>
      )}
      {mode === 'schedule' && (
        <form className="mt-2 space-y-2" onSubmit={(e) => (e.preventDefault(), go('wrap_scheduled', { wrapAt: new Date(wrapAt).toISOString() }))}>
          <label className="block text-xs font-medium">
            Wrap appointment
            <input type="datetime-local" required value={wrapAt} onChange={(e) => setWrapAt(e.target.value)} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm" />
          </label>
          <FormButtons busy={busy} label="Book" onCancel={() => setMode(null)} />
        </form>
      )}
      {mode === 'activate' && (
        <form className="mt-2 space-y-2" onSubmit={(e) => (e.preventDefault(), go('active', { deviceId, campaignId }))}>
          <label className="block text-xs font-medium">
            Device in the decal
            <select required value={deviceId} onChange={(e) => setDeviceId(e.target.value)} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm">
              <option value="">Choose a free device</option>
              {freeDevices.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.id}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium">
            Campaign
            <select required value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm">
              {liveCampaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.brand}: {c.name}
                </option>
              ))}
            </select>
          </label>
          <FormButtons busy={busy} label="Go live" onCancel={() => setMode(null)} />
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-bad">
          {error}
        </p>
      )}
    </article>
  );
}

function FormButtons({ busy, label, danger, onCancel }: { busy: boolean; label: string; danger?: boolean; onCancel: () => void }) {
  return (
    <div className="flex gap-1.5">
      <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy}>
        {busy ? 'Saving…' : label}
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

/** Tomorrow at 10:00 local, as a datetime-local value. */
function defaultWrapTime(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
}
