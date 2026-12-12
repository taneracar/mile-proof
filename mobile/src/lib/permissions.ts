import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';

export interface PermissionSnapshot {
  granted: boolean;
  canAskAgain: boolean;
}

export type LocationStep =
  | { step: 'ask-foreground' }
  | { step: 'foreground-blocked' }
  | { step: 'ask-background' }
  | { step: 'background-blocked' }
  | { step: 'ready'; background: boolean };

/**
 * What to show next on the location screen. Foreground first (iOS "While
 * Using"), then background ("Always") with its own explanation; once the OS
 * will not ask again, the only way forward is the Settings app. A driver who
 * declines background can still drive with the app open.
 */
export function nextLocationStep(fg: PermissionSnapshot, bg: PermissionSnapshot, backgroundSkipped: boolean): LocationStep {
  if (!fg.granted) return fg.canAskAgain ? { step: 'ask-foreground' } : { step: 'foreground-blocked' };
  if (bg.granted) return { step: 'ready', background: true };
  if (backgroundSkipped) return { step: 'ready', background: false };
  return bg.canAskAgain ? { step: 'ask-background' } : { step: 'background-blocked' };
}

export const SKIPPED = 'background-location-skipped';

/** Reads both permissions from the OS and decides the next step. */
export async function currentLocationStep(backgroundAllowed: boolean): Promise<LocationStep> {
  const fg = await Location.getForegroundPermissionsAsync();
  const bg = await Location.getBackgroundPermissionsAsync();
  const skipped = !backgroundAllowed || (await AsyncStorage.getItem(SKIPPED)) === '1';
  return nextLocationStep(fg, bg, skipped);
}
