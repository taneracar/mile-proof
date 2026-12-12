import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';

const DRIVER = 'driver-id';
const DEVICE_KEY = 'device-key';

/** The driver id is not secret; the device pairing code is kept in the keychain. */
export const session = {
  driverId: () => AsyncStorage.getItem(DRIVER),
  setDriverId: (id: string) => AsyncStorage.setItem(DRIVER, id),
  deviceKey: () => SecureStore.getItemAsync(DEVICE_KEY),
  setDeviceKey: (k: string) => SecureStore.setItemAsync(DEVICE_KEY, k),
  async clear() {
    await AsyncStorage.removeItem(DRIVER);
    await SecureStore.deleteItemAsync(DEVICE_KEY);
  },
};

export function useDriverId() {
  const [id, setId] = useState<string | null | undefined>(undefined);
  const reload = useCallback(() => void session.driverId().then(setId), []);
  useEffect(reload, [reload]);
  return { driverId: id, reload };
}
