import { Redirect } from 'expo-router';
import { useDriverId } from '@/lib/session';

export default function Index() {
  const { driverId } = useDriverId();
  if (driverId === undefined) return null;
  return <Redirect href={driverId ? '/status' : '/welcome'} />;
}
