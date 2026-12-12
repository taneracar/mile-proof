import { useState, useSyncExternalStore } from 'react';
import { analyticsMode, events, flag, FLAGS, subscribe, type Flag } from '../analytics.ts';

let version = 0;
const sub = (cb: () => void) =>
  subscribe(() => {
    version++;
    cb();
  });

/** Shows the events the dashboard sends and the flags it sees, so the tracking plan can be checked by eye. */
export function AnalyticsPanel() {
  useSyncExternalStore(sub, () => version);
  const [open, setOpen] = useState(false);
  const list = events();
  return (
    <div className="no-print fixed right-4 bottom-4 z-30">
      {open && (
        <div className="mb-2 max-h-[60vh] w-80 overflow-auto rounded-2xl border border-line bg-white p-4 text-xs shadow-xl" role="region" aria-label="Analytics debug">
          <p className="font-semibold">Feature flags</p>
          <ul className="mt-1 space-y-0.5">
            {(Object.keys(FLAGS) as Flag[]).map((f) => (
              <li key={f} className="flex justify-between font-mono">
                <span>{f}</span>
                <span>{flag(f) ? 'on' : 'off'}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-muted">Override with ?ff_case-study-editor=on</p>
          <p className="mt-3 font-semibold">Events ({analyticsMode() === 'posthog' ? 'sent to PostHog' : 'local only, no key set'})</p>
          <ul className="mt-1 space-y-1.5">
            {list.map((e, i) => (
              <li key={i} className="font-mono">
                <span className="font-semibold">{e.event}</span> <span className="text-muted">{JSON.stringify(e.props)}</span>
              </li>
            ))}
            {!list.length && <li className="text-muted">None yet.</li>}
          </ul>
        </div>
      )}
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium shadow-sm hover:border-ink/40">
        Analytics · {list.length}
      </button>
    </div>
  );
}
