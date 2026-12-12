import { renderHook } from '@testing-library/react-native';
import { useAnalytics } from '@/lib/analytics';
import { addFix, haversineMeters } from '../src/lib/geo';
import { nextLocationStep } from '../src/lib/permissions';

const yes = { granted: true, canAskAgain: true };
const ask = { granted: false, canAskAgain: true };
const blocked = { granted: false, canAskAgain: false };

describe('nextLocationStep', () => {
  it('asks for foreground first, then background', () => {
    expect(nextLocationStep(ask, ask, false)).toEqual({ step: 'ask-foreground' });
    expect(nextLocationStep(yes, ask, false)).toEqual({ step: 'ask-background' });
    expect(nextLocationStep(yes, yes, false)).toEqual({ step: 'ready', background: true });
  });

  it('sends a driver to Settings once the OS will not ask again', () => {
    expect(nextLocationStep(blocked, ask, false)).toEqual({ step: 'foreground-blocked' });
    expect(nextLocationStep(yes, blocked, false)).toEqual({ step: 'background-blocked' });
  });

  it('lets a driver who declines background drive with the app open', () => {
    expect(nextLocationStep(yes, ask, true)).toEqual({ step: 'ready', background: false });
    expect(nextLocationStep(yes, blocked, true)).toEqual({ step: 'ready', background: false });
  });
});

describe('addFix', () => {
  const t0 = 1_700_000_000_000;
  it('adds distance between good fixes', () => {
    let st = { last: null, meters: 0 } as Parameters<typeof addFix>[0];
    st = addFix(st, { lat: 34, lng: -118, atMs: t0 });
    st = addFix(st, { lat: 34.001, lng: -118, atMs: t0 + 15_000 });
    expect(st.meters).toBeCloseTo(haversineMeters(34, -118, 34.001, -118), 6);
  });

  it('ignores poor fixes and jumps, and restarts after a long gap', () => {
    let st = addFix({ last: null, meters: 0 }, { lat: 34, lng: -118, atMs: t0 });
    st = addFix(st, { lat: 34.001, lng: -118, atMs: t0 + 15_000, accuracyM: 80 });
    st = addFix(st, { lat: 34.3, lng: -118, atMs: t0 + 30_000 });
    expect(st.meters).toBe(0);
    st = addFix(st, { lat: 34.05, lng: -118, atMs: t0 + 20 * 60_000 });
    expect(st.meters).toBe(0);
    expect(st.last?.lat).toBe(34.05);
  });
});

describe('useAnalytics', () => {
  it('returns the same functions on every render, so effects depending on them do not loop', async () => {
    const { result, rerender } = await renderHook(() => useAnalytics());
    const first = result.current;
    await rerender({});
    expect(result.current.track).toBe(first.track);
    expect(result.current.flag).toBe(first.flag);
  });
});
