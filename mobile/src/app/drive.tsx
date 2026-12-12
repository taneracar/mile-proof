import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { api, type Driver, type Earnings } from '@/lib/api';
import { useAnalytics } from '@/lib/analytics';
import { METERS_PER_MILE } from '@/lib/geo';
import type { QueueStatus } from '@/lib/queue';
import { session } from '@/lib/session';
import { isOnShift, onShiftDistance, queue, shiftMeters, startShift, stopShift } from '@/lib/tracking';
import { Button, Card, colors, Eyebrow, s } from '@/components/ui';
import { currentLocationStep } from '@/lib/permissions';

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export default function Drive() {
  const { track, flag } = useAnalytics();
  const [driver, setDriver] = useState<Driver | null>(null);
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [onShift, setOnShift] = useState(false);
  const [meters, setMeters] = useState(shiftMeters());
  const [q, setQ] = useState<QueueStatus | null>(null);
  const [paired, setPaired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const id = await session.driverId();
    if (!id) return;
    setPaired(Boolean(await session.deviceKey()));
    setOnShift(await isOnShift());
    setQ(await queue.getStatus());
    try {
      const [d, e] = await Promise.all([api.driver(id), api.earnings(id)]);
      setDriver(d);
      setEarnings(e);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      const t = setInterval(refresh, 10_000);
      return () => clearInterval(t);
    }, [refresh]),
  );
  useEffect(() => onShiftDistance(setMeters), []);

  async function toggle() {
    setError(null);
    if (onShift) {
      await stopShift();
      track('shift_ended', { miles: Number((meters / METERS_PER_MILE).toFixed(1)) });
      return refresh();
    }
    if (!paired) return router.push('/pair');
    const step = await currentLocationStep(flag('background-tracking'));
    if (step.step !== 'ready') return router.push('/location');
    if (!driver?.deviceId) return setError('No device is assigned to you yet.');
    setBusy(true);
    try {
      await startShift({ deviceId: driver.deviceId, background: step.background });
      track('shift_started', { background: step.background });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const offline = q?.nextRetryAt != null;

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} contentInsetAdjustmentBehavior="automatic">
      <Card style={{ backgroundColor: colors.ink, borderColor: colors.ink, padding: 22 }}>
        <Text style={[s.eyebrow, { color: '#a9a7a0' }]}>{onShift ? 'On shift' : 'Today'}</Text>
        <Text testID="shift-miles" style={{ color: '#fff', fontSize: 52, fontWeight: '700', letterSpacing: -1.5 }} accessibilityLabel={`${(meters / METERS_PER_MILE).toFixed(1)} miles this shift`}>
          {(onShift ? meters / METERS_PER_MILE : (earnings?.todayMiles ?? 0)).toFixed(1)}
          <Text style={{ fontSize: 22, color: '#a9a7a0' }}> mi</Text>
        </Text>
        <Text style={{ color: colors.lime, fontSize: 16, fontWeight: '600' }}>{earnings ? `${usd(earnings.todayCents)} earned today` : ' '}</Text>
      </Card>

      <Button testID="shift-toggle" title={onShift ? 'End shift' : paired ? 'Start shift' : 'Pair device to start'} onPress={toggle} busy={busy} variant={onShift ? 'secondary' : 'primary'} />
      {error && <Text style={s.error}>{error}</Text>}

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Card style={{ flex: 1 }}>
          <Eyebrow>All time</Eyebrow>
          <Text style={s.h2}>{earnings ? usd(earnings.totalCents) : '—'}</Text>
          <Text style={s.muted}>{earnings ? `${earnings.miles.toFixed(earnings.miles < 10 ? 1 : 0)} miles` : ' '}</Text>
        </Card>
        <Card style={{ flex: 1 }}>
          <Eyebrow>Sync</Eyebrow>
          <Text testID="sync-status" style={s.h2}>
            {q ? (q.pending === 0 ? 'Up to date' : `${q.pending} waiting`) : '—'}
          </Text>
          <Text style={s.muted}>{offline ? 'Offline, will retry' : q?.lastUploadAt ? `Last sent ${new Date(q.lastUploadAt).toLocaleTimeString()}` : 'Nothing sent yet'}</Text>
        </Card>
      </View>
      <Text style={s.muted}>Miles here use the same checks as your pay: poor GPS fixes and jumps are left out, so the two always match.</Text>
    </ScrollView>
  );
}
