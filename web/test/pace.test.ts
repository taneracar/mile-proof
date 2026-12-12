import { elapsedShare, projectedImpressions } from '../src/pace.ts';
import { fmt, QUALITY_LABELS } from '../src/format.ts';

const start = '2026-12-01T00:00:00Z';
const end = '2026-12-11T00:00:00Z';

describe('campaign pace', () => {
  it('measures how much of the flight has passed, clamped to 0..1', () => {
    expect(elapsedShare(start, end, Date.parse('2026-11-30T00:00:00Z'))).toBe(0);
    expect(elapsedShare(start, end, Date.parse('2026-12-03T12:00:00Z'))).toBeCloseTo(0.25);
    expect(elapsedShare(start, end, Date.parse('2026-12-20T00:00:00Z'))).toBe(1);
  });

  it('projects the end total from the pace so far', () => {
    expect(projectedImpressions(100_000, start, end, Date.parse('2026-12-03T12:00:00Z'))).toBeCloseTo(400_000);
    expect(projectedImpressions(5, start, end, Date.parse('2026-11-30T00:00:00Z'))).toBe(0);
  });
});

describe('formatting', () => {
  it('formats relative times and money', () => {
    const now = Date.parse('2026-12-11T12:00:00Z');
    expect(fmt.ago('2026-12-11T11:59:30Z', now)).toBe('30s ago');
    expect(fmt.ago('2026-12-11T09:00:00Z', now)).toBe('3h ago');
    expect(fmt.ago(null, now)).toBe('never');
    expect(fmt.usd(123456)).toBe('$1,234.56');
  });

  it('has a plain-language label for every quality reason the server reports', () => {
    const reasons = ['bad_coordinates', 'future_timestamp', 'too_old', 'implausible_impressions', 'duplicate_upload', 'late_ping', 'gps_jump', 'low_accuracy', 'clock_skew', 'signal_gap', 'outside_campaign'];
    expect(reasons.filter((r) => !QUALITY_LABELS[r])).toEqual([]);
  });
});
