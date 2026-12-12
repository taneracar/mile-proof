import { z } from 'zod';

export const MARKETS = ['Los Angeles', 'Orange County', 'San Diego', 'Austin'] as const;
/** Wraps peel badly on old paint, so vehicles older than this are not accepted. */
export const MAX_VEHICLE_AGE_YEARS = 12;

export type DriverStatus = 'applied' | 'approved' | 'rejected' | 'wrap_scheduled' | 'active' | 'offboarded';

export function signupSchema(now: Date) {
  const year = now.getUTCFullYear();
  return z.object({
    email: z.email().max(254).transform((s) => s.trim()),
    fullName: z.string().trim().min(2).max(120),
    // US numbers only for now: 10 digits, with or without +1 and punctuation.
    phone: z
      .string()
      .transform((s) => s.replace(/[^\d+]/g, ''))
      .refine((s) => /^(\+1)?[2-9]\d{9}$/.test(s), 'Use a US phone number')
      .transform((s) => (s.startsWith('+1') ? s : `+1${s}`)),
    market: z.enum(MARKETS),
    vehicleMake: z.string().trim().min(2).max(40),
    vehicleModel: z.string().trim().min(1).max(40),
    vehicleYear: z
      .number()
      .int()
      .min(year - MAX_VEHICLE_AGE_YEARS, `Vehicles from ${year - MAX_VEHICLE_AGE_YEARS} or newer`)
      .max(year + 1),
  });
}
export type SignupInput = z.input<ReturnType<typeof signupSchema>>;
export type Signup = z.output<ReturnType<typeof signupSchema>>;

export interface TransitionRule {
  to: DriverStatus;
  /** Extra fields the step needs. */
  needs: ('wrapAt' | 'deviceId' | 'campaignId' | 'note')[];
  notify?: { kind: string; title: string; body: (ctx: { wrapAt?: string; campaignName?: string }) => string };
}

/**
 * Who can move where. Ops drives every step; a driver only ever applies.
 * Anything not in this table is refused, so a status can never skip a step.
 */
export const TRANSITIONS: Record<DriverStatus, TransitionRule[]> = {
  applied: [
    {
      to: 'approved',
      needs: [],
      notify: { kind: 'approved', title: "You're approved", body: () => "Next we'll book a time to wrap your car." },
    },
    { to: 'rejected', needs: ['note'], notify: { kind: 'rejected', title: 'Application update', body: () => "We can't take your car right now. Thanks for applying." } },
  ],
  approved: [
    {
      to: 'wrap_scheduled',
      needs: ['wrapAt'],
      notify: {
        kind: 'wrap_scheduled',
        title: 'Wrap booked',
        body: ({ wrapAt }) => `Your wrap is booked for ${formatLaTime(wrapAt!)}.`,
      },
    },
    { to: 'rejected', needs: ['note'] },
  ],
  wrap_scheduled: [
    {
      to: 'active',
      needs: ['deviceId', 'campaignId'],
      notify: {
        kind: 'active',
        title: "You're live",
        body: ({ campaignName }) => `You're driving for ${campaignName}. Start a shift to earn.`,
      },
    },
    { to: 'approved', needs: ['note'] },
  ],
  active: [{ to: 'offboarded', needs: ['note'] }],
  rejected: [],
  offboarded: [],
};

export function allowedNext(from: DriverStatus): DriverStatus[] {
  return TRANSITIONS[from].map((t) => t.to);
}

export function findTransition(from: DriverStatus, to: DriverStatus): TransitionRule | undefined {
  return TRANSITIONS[from].find((t) => t.to === to);
}

export const PIPELINE: DriverStatus[] = ['applied', 'approved', 'wrap_scheduled', 'active'];

export function formatLaTime(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}
