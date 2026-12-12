import { useEffect, useRef } from 'react';
import type { ApiClient } from '../api/client.ts';
import { fmt } from '../format.ts';
import { usePoll } from '../hooks.ts';
import { Button } from './ui.tsx';

const LABEL: Record<string, string> = { applied: 'Applied', approved: 'Approved', rejected: 'Rejected', wrap_scheduled: 'Wrap booked', active: 'Live on a campaign', offboarded: 'Offboarded' };

export function DriverPanel({ client, driverId, onClose }: { client: ApiClient; driverId: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const driver = usePoll(() => client.getDriver(driverId), [driverId]);
  const notes = usePoll(() => client.notificationsFor(driverId), [driverId]);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const d = driver.data;
  return (
    <dialog ref={ref} onClose={onClose} className="m-0 ml-auto h-dvh max-h-none w-full max-w-md bg-paper p-0 backdrop:bg-black/30" aria-label="Driver details">
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-line p-5">
          <div>
            <h2 className="text-lg font-semibold">{d?.fullName ?? 'Loading…'}</h2>
            {d && (
              <p className="text-sm text-muted">
                {d.vehicle.year} {d.vehicle.make} {d.vehicle.model} · {d.market}
              </p>
            )}
          </div>
          <Button variant="ghost" onClick={() => ref.current?.close()} aria-label="Close">
            Close
          </Button>
        </header>
        <div className="flex-1 space-y-6 overflow-auto p-5">
          {d && (
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted">Email</dt>
                <dd className="truncate">{d.email}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Phone</dt>
                <dd>{d.phone}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Status</dt>
                <dd>{LABEL[d.status]}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Device</dt>
                <dd>{d.deviceId ?? 'None'}</dd>
              </div>
            </dl>
          )}
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">History</h3>
            <ol className="mt-3 space-y-3 border-l border-line pl-4">
              {d?.events.map((e, i) => (
                <li key={i} className="relative">
                  <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-paper bg-ink" aria-hidden />
                  <p className="text-sm font-medium">{LABEL[e.to]}</p>
                  <p className="text-xs text-muted">
                    {fmt.dateTime(e.at)} · {e.actor}
                    {e.note ? ` · “${e.note}”` : ''}
                  </p>
                </li>
              ))}
            </ol>
          </section>
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Push notifications sent</h3>
            <ul className="mt-3 space-y-2">
              {notes.data?.map((n, i) => (
                <li key={i} className="rounded-xl border border-line bg-white p-3">
                  <p className="text-sm font-medium">{n.title}</p>
                  <p className="text-sm text-muted">{n.body}</p>
                  <p className="mt-1 text-xs text-muted">{n.sentAt ? `Sent ${fmt.dateTime(n.sentAt)}` : 'Queued'}</p>
                </li>
              ))}
              {notes.data?.length === 0 && <li className="text-sm text-muted">None yet.</li>}
            </ul>
          </section>
        </div>
      </div>
    </dialog>
  );
}
