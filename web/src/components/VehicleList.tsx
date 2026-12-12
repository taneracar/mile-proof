import type { CampaignSummary } from '@mile-proof/core';
import { fmt } from '../format.ts';
import { LiveDot } from './ui.tsx';

export function VehicleList({ vehicles, now }: { vehicles: CampaignSummary['vehicles']; now: number }) {
  if (!vehicles.length) return <p className="text-sm text-muted">No vehicles have reported yet.</p>;
  return (
    <ul className="-mx-2 max-h-[420px] divide-y divide-line overflow-auto" aria-label="Vehicles">
      {vehicles.map((v) => (
        <li key={v.deviceId} className="flex items-center gap-3 px-2 py-2.5">
          <LiveDot live={v.live} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{v.driverName ?? v.deviceId}</p>
            <p className="truncate text-xs text-muted">
              {v.vehicle ?? 'Unassigned'} · {v.live ? 'live' : fmt.ago(v.lastSeenAt, now)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm font-semibold">{fmt.compact(v.impressions)}</p>
            <p className="text-xs text-muted">{fmt.int(v.miles)} mi</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
