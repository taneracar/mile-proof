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
