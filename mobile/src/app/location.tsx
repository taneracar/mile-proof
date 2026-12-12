import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState, Linking, ScrollView, Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { currentLocationStep, SKIPPED, type LocationStep } from '@/lib/permissions';
import { useAnalytics } from '@/lib/analytics';
import { Button, Card, s } from '@/components/ui';


const COPY: Record<LocationStep['step'], { title: string; body: string }> = {
  'ask-foreground': { title: 'Count your miles', body: 'During a shift we record where the car goes so brands see real routes and you get paid for every mile. Nothing is recorded when you are off shift.' },
  'foreground-blocked': { title: 'Location is off', body: 'Mile Proof cannot count miles without location. Turn it on in Settings, under Location, choosing "While Using the App" or "Always".' },
  'ask-background': { title: 'Keep counting in the background', body: 'Choose "Always" so miles still count while you use maps or music. A blue pill shows whenever we are tracking, and it stops when you end the shift.' },
  'background-blocked': { title: 'Background location is off', body: 'You can still drive with Mile Proof open. To count miles with other apps open, choose "Always" in Settings.' },
  ready: { title: "You're set", body: '' },
};

export default function LocationScreen() {
  const { track, flag } = useAnalytics();
  const [step, setStep] = useState<LocationStep | null>(null);
  const left = useRef(false);

  // Several triggers can land at once (focus, the app becoming active after the
  // system prompt, the button's own callback): leave the screen only once.
  const refresh = useCallback(async () => {
    const next = await currentLocationStep(flag('background-tracking'));
    if (left.current) return;
    // iOS answers "not yet" while its own prompt is still on screen: wait for the
    // app to become active again instead of flashing the blocked copy.
    if (AppState.currentState !== 'active' && next.step.endsWith('blocked')) return;
    setStep(next);
    track('location_step', { step: next.step });
    if (next.step === 'ready') {
      left.current = true;
      if (router.canGoBack()) router.back();
      else router.replace('/drive');
    }
  }, [flag, track]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      // Coming back from Settings: check again.
      const sub = AppState.addEventListener('change', (st) => st === 'active' && void refresh());
      return () => sub.remove();
    }, [refresh]),
  );

  if (!step || step.step === 'ready') return null;
  const copy = COPY[step.step];

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <Text testID="location-title" accessibilityRole="header" style={s.h1}>
        {copy.title}
      </Text>
      <Card>
        <Text style={s.body}>{copy.body}</Text>
      </Card>
      {step.step === 'ask-foreground' && (
        <Button testID="allow-location" title="Allow location" onPress={async () => (await Location.requestForegroundPermissionsAsync(), refresh())} />
      )}
      {step.step === 'ask-background' && (
        <>
          <Button testID="allow-background" title="Allow all the time" onPress={async () => (await Location.requestBackgroundPermissionsAsync(), refresh())} />
          <Button testID="skip-background" title="Only while the app is open" variant="ghost" onPress={async () => (await AsyncStorage.setItem(SKIPPED, '1'), refresh())} />
        </>
      )}
      {(step.step === 'foreground-blocked' || step.step === 'background-blocked') && (
        <>
          <Button testID="open-settings" title="Open Settings" onPress={() => Linking.openSettings()} />
          {step.step === 'background-blocked' && <Button title="Drive with the app open" variant="ghost" onPress={async () => (await AsyncStorage.setItem(SKIPPED, '1'), refresh())} />}
        </>
      )}
    </ScrollView>
  );
}
