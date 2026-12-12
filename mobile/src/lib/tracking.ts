import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { api } from './api';
import { addFix, type Fix } from './geo';
import { PingQueue } from './queue';
import { session } from './session';

export const LOCATION_TASK = 'mile-proof-shift-location';

let deviceId: string | null = null;

/** One queue for the whole app; the background task and the shift screen share it. */
export const queue = new PingQueue(AsyncStorage, async (pings) => {
  const key = await session.deviceKey();
  const id = deviceId ?? (await AsyncStorage.getItem('device-id'));
  if (!key || !id) throw new Error('Device not paired');
  return api.uploadPings(id, key, pings);
});

let shift = { last: null as Fix | null, meters: 0 };
const listeners = new Set<(meters: number) => void>();
export const onShiftDistance = (fn: (m: number) => void) => (listeners.add(fn), () => void listeners.delete(fn));
export const shiftMeters = () => shift.meters;

export async function handleLocations(locations: Location.LocationObject[]) {
  const fixes = locations.map((l) => ({
    recordedAt: new Date(l.timestamp).toISOString(),
    lat: l.coords.latitude,
    lng: l.coords.longitude,
    speedMps: l.coords.speed != null && l.coords.speed >= 0 ? l.coords.speed : null,
    accuracyM: l.coords.accuracy ?? null,
    // The phone is not the camera: impressions come from the device in the decal.
    impressions: 0,
  }));
  for (const l of locations) shift = addFix(shift, { lat: l.coords.latitude, lng: l.coords.longitude, atMs: l.timestamp, accuracyM: l.coords.accuracy });
  listeners.forEach((fn) => fn(shift.meters));
  await queue.enqueue(fixes);
  await queue.flush();
}

// Must be defined at module scope so iOS can wake the app straight into it.
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return;
  await handleLocations(data.locations);
});

let foregroundSub: Location.LocationSubscription | null = null;

export async function startShift(opts: { deviceId: string; background: boolean }) {
  deviceId = opts.deviceId;
  await AsyncStorage.setItem('device-id', opts.deviceId);
  shift = { last: null, meters: 0 };
  if (opts.background) {
    await Location.startLocationUpdatesAsync(LOCATION_TASK, {
      accuracy: Location.Accuracy.High,
      distanceInterval: 25,
      timeInterval: 15_000,
      activityType: Location.ActivityType.AutomotiveNavigation,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: { notificationTitle: 'Shift in progress', notificationBody: 'Mile Proof is counting your miles.', notificationColor: '#141414' },
    });
  } else {
    foregroundSub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 25, timeInterval: 15_000 }, (l) => void handleLocations([l]));
  }
}

export async function stopShift() {
  foregroundSub?.remove();
  foregroundSub = null;
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  await queue.flush();
}

export async function isOnShift() {
  return foregroundSub !== null || (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false));
}
