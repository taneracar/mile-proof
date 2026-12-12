import { fmt, QUALITY_LABELS } from '../format.ts';

export function QualityPanel({ quality, pings }: { quality: Record<string, number>; pings: number }) {
  const entries = Object.entries(quality).sort((a, b) => b[1] - a[1]);
  const dropped = entries.filter(([k]) => QUALITY_LABELS[k]?.dropped).reduce((a, [, v]) => a + v, 0);
  return (
    <div>
      <p className="text-sm text-muted">
        <span className="font-semibold text-ink">{fmt.int(pings)}</span> pings counted. <span className="font-semibold text-ink">{fmt.int(dropped)}</span> left out of distance or the map.
      </p>
      <ul className="mt-3 space-y-2.5">
        {entries.map(([reason, count]) => {
          const l = QUALITY_LABELS[reason] ?? { label: reason, help: '', dropped: false };
          return (
            <li key={reason} className="flex gap-3">
              <span className={`mt-1.5 inline-block size-2 shrink-0 rounded-full ${l.dropped ? 'bg-heat' : 'bg-line'}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex justify-between gap-2 text-sm">
                  <span>{l.label}</span>
                  <span className="font-semibold">{fmt.int(count)}</span>
                </p>
                <p className="text-xs leading-snug text-muted">{l.help}</p>
              </div>
            </li>
          );
        })}
        {!entries.length && <li className="text-sm text-muted">Nothing flagged yet.</li>}
      </ul>
    </div>
  );
}
