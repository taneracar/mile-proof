import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export type PushResult = { ok: true } | { ok: false; reason: 'denied' | 'no-project' | 'simulator' | 'error'; message: string };

/** Asks for permission, gets an Expo push token and sends it to the API. */
export async function enablePush(driverId: string): Promise<PushResult> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Updates', importance: Notifications.AndroidImportance.HIGH });
  }
  const current = await Notifications.getPermissionsAsync();
  const perm = current.granted ? current : await Notifications.requestPermissionsAsync();
  if (!perm.granted) return { ok: false, reason: 'denied', message: 'Notifications are off. You can turn them on in Settings.' };
  const projectId = Constants.easConfig?.projectId ?? (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  if (!projectId) return { ok: false, reason: 'no-project', message: 'Push needs an EAS project id (eas init). Updates still show in the app.' };
  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await api.registerPushToken(driverId, token, Platform.OS === 'ios' ? 'ios' : 'android');
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: Device.isDevice ? 'error' : 'simulator', message: (e as Error).message };
  }
}
