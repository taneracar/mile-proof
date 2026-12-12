import { PostHogProvider, usePostHog } from 'posthog-react-native';
import { useMemo, type ReactNode } from 'react';

const key = process.env.EXPO_PUBLIC_POSTHOG_KEY;
const host = process.env.EXPO_PUBLIC_POSTHOG_HOST ?? 'https://us.i.posthog.com';

/** PostHog when EXPO_PUBLIC_POSTHOG_KEY is set; otherwise events go to the dev console. */
export function AnalyticsProvider({ children }: { children: ReactNode }) {
  if (!key) return <>{children}</>;
  return (
    <PostHogProvider projectToken={key} options={{ host }} autocapture={{ captureScreens: true, captureTouches: false }}>
      {children}
    </PostHogProvider>
  );
}

export type DriverEvent = 'signup_submitted' | 'signup_failed' | 'location_step' | 'push_enabled' | 'shift_started' | 'shift_ended' | 'device_paired';

export const FLAG_DEFAULTS = {
  /** Ask for "Always" location. Off means foreground-only shifts. */
  'background-tracking': true,
} as const;

export function useAnalytics() {
  const ph = key ? usePostHog() : null;
  // Stable across renders: screens put these in effect dependencies.
  return useMemo(() => ({
    track(event: DriverEvent, props: Record<string, string | number | boolean> = {}) {
      if (ph) ph.capture(event, props);
      else if (__DEV__) console.log('[analytics]', event, props);
    },
    flag(name: keyof typeof FLAG_DEFAULTS): boolean {
      const v = ph?.isFeatureEnabled(name);
      return typeof v === 'boolean' ? v : FLAG_DEFAULTS[name];
    },
  }), [ph]);
}
