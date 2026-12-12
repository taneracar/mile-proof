/** Sends one notification to a driver's devices through Expo's push service. */
export type Sender = (n: { driverId: string; tokens: string[]; title: string; body: string }) => Promise<void>;

export const logSender: Sender = async (n) => {
  console.log(`[push] ${n.driverId} (${n.tokens.length} device): ${n.title}: ${n.body}`);
};

export function expoPushSender(accessToken?: string, fetchImpl: typeof fetch = fetch): Sender {
  return async (n) => {
    const res = await fetchImpl('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify(n.tokens.map((to) => ({ to, title: n.title, body: n.body, sound: 'default', data: { driverId: n.driverId } }))),
    });
    // A 5xx leaves the notification unsent so the next drain retries it.
    if (!res.ok) throw new Error(`Expo push failed: ${res.status}`);
  };
}
