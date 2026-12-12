import '@/lib/tracking'; // registers the background location task at startup
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AnalyticsProvider } from '@/lib/analytics';
import { colors } from '@/components/ui';

export default function RootLayout() {
  return (
    <AnalyticsProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShadowVisible: false, headerStyle: { backgroundColor: colors.paper }, headerTintColor: colors.ink, contentStyle: { backgroundColor: colors.paper } }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="welcome" options={{ headerShown: false, statusBarStyle: "light" }} />
        <Stack.Screen name="signup" options={{ title: 'Apply to drive' }} />
        <Stack.Screen name="status" options={{ title: 'Your application', headerBackVisible: false }} />
        <Stack.Screen name="location" options={{ title: 'Location', presentation: 'modal' }} />
        <Stack.Screen name="pair" options={{ title: 'Pair your device', presentation: 'modal' }} />
        <Stack.Screen name="drive" options={{ title: 'Shift' }} />
      </Stack>
    </AnalyticsProvider>
  );
}
