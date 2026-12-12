import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { api, type Driver, type DriverStatus } from '@/lib/api';
import { enablePush } from '@/lib/push';
import { useAnalytics } from '@/lib/analytics';
import { session } from '@/lib/session';
import { Button, Card, colors, Eyebrow, s } from '@/components/ui';

const STEPS: { status: DriverStatus; title: string; next: string }[] = [
  { status: 'applied', title: 'Application received', next: 'We check your car, usually within a day.' },
  { status: 'approved', title: 'Approved', next: "We'll book a time to wrap your car." },
  { status: 'wrap_scheduled', title: 'Wrap booked', next: 'Bring the car in. It takes about two hours.' },
  { status: 'active', title: "You're live", next: 'Start a shift whenever you drive.' },
];

export default function Status() {
  const { track } = useAnalytics();
  const [driver, setDriver] = useState<Driver | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [push, setPush] = useState<string | null>(null);

  const load = useCallback(async () => {
    const id = await session.driverId();
    if (!id) return router.replace('/welcome');
    try {
      setDriver(await api.driver(id));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      const t = setInterval(load, 10_000);
      return () => clearInterval(t);
    }, [load]),
  );

  const current = driver ? STEPS.findIndex((x) => x.status === driver.status) : -1;
  const closed = driver?.status === 'rejected' || driver?.status === 'offboarded';

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} contentInsetAdjustmentBehavior="automatic" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await load(), setRefreshing(false))} />}>
      {error && <Text style={s.error}>{error}</Text>}
      {driver && (
        <>
          <View>
            <Text testID="status-title" accessibilityRole="header" style={s.h1}>
              {closed ? 'Application closed' : STEPS[current]?.title}
            </Text>
            <Text style={[s.muted, { marginTop: 4 }]}>
              {driver.vehicle.year} {driver.vehicle.make} {driver.vehicle.model}
            </Text>
          </View>

          {!closed && (
            <Card>
              {STEPS.map((step, i) => {
                const done = i < current;
                const now = i === current;
                return (
                  <View key={step.status} style={{ flexDirection: 'row', gap: 12, paddingVertical: 6 }} accessibilityLabel={`${step.title}: ${done ? 'done' : now ? 'current step' : 'to do'}`}>
                    <View style={{ width: 22, height: 22, borderRadius: 11, marginTop: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? colors.ink : now ? colors.lime : colors.line }}>
                      {done && <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>✓</Text>}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.body, { fontWeight: now ? '600' : '400', color: i > current ? colors.muted : colors.ink }]}>{step.title}</Text>
                      {now && <Text style={s.muted}>{step.status === 'wrap_scheduled' && driver.wrapAt ? `Booked for ${new Date(driver.wrapAt).toLocaleString()}` : step.next}</Text>}
                    </View>
                  </View>
                );
              })}
            </Card>
          )}

          {driver.status === 'active' ? (
            <Button testID="go-drive" title="Start driving" onPress={() => router.push('/drive')} />
          ) : (
            !closed && (
              <Card>
                <Eyebrow>Stay in the loop</Eyebrow>
                <Text style={s.body}>Get a notification the moment your application moves.</Text>
                <Button
                  testID="enable-push"
                  title="Turn on notifications"
                  variant="secondary"
                  onPress={async () => {
                    const r = await enablePush(driver.id);
                    track('push_enabled', { ok: r.ok, reason: r.ok ? 'ok' : r.reason });
                    setPush(r.ok ? "You're set. We'll let you know." : r.message);
                  }}
                />
                {push && <Text style={s.muted}>{push}</Text>}
              </Card>
            )
          )}
        </>
      )}
      {__DEV__ && (
        <Button
          title="Reset app (dev)"
          variant="ghost"
          onPress={async () => {
            await session.clear();
            router.replace('/welcome');
          }}
        />
      )}
    </ScrollView>
  );
}
