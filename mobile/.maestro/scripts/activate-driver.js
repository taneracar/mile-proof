// Ops side of the demo, run by Maestro before flow 03: takes the newest applicant
// through approval, wrap booking and go-live on the local API. Uses Maestro's
// built-in http and json helpers, so no shell or curl is needed.
const api = typeof API_URL !== 'undefined' ? API_URL : 'http://localhost:4317';
const device = typeof DEVICE_ID !== 'undefined' ? DEVICE_ID : 'dev-18';
const headers = { 'content-type': 'application/json' };

const list = json(http.get(api + '/v1/drivers?status=applied').body);
if (!list.length) throw new Error('No applicants: run 01-signup.yaml first');
const id = list[list.length - 1].id;

const wrapAt = new Date(Date.now() + 2 * 3600e3).toISOString();
const steps = [
  { to: 'approved', actor: 'maestro' },
  { to: 'wrap_scheduled', actor: 'maestro', wrapAt: wrapAt },
  { to: 'active', actor: 'maestro', deviceId: device, campaignId: 'lumen-summer' },
];
for (const body of steps) {
  const res = http.post(api + '/v1/drivers/' + id + '/transitions', { headers: headers, body: JSON.stringify(body) });
  if (res.status !== 200) throw new Error(body.to + ' failed: ' + res.status + ' ' + res.body);
}
output.driverId = id;
