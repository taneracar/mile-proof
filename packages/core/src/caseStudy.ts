/**
 * Case studies are filled from a template so sales can change the wording
 * without a deploy, while every number comes from the frozen stats snapshot.
 */
export const DEFAULT_TEMPLATE = `# {{brand}}: {{campaign}}

**{{impressions}} verified impressions** across {{market}}, from {{vehicles}} wrapped vehicles driving {{miles}} miles between {{start}} and {{end}}.

## Results

| Metric | Result |
| --- | --- |
| Verified impressions | {{impressions}} |
| While moving | {{movingShare}} |
| Goal | {{goal}} ({{goalPct}} reached) |
| Miles driven | {{miles}} |
| Vehicles | {{vehicles}} |
| Cost per 1,000 impressions | {{cpm}} |

## Where people saw it

{{topAreas}}

## When it worked best

The strongest hour was **{{bestHour}}** (Pacific). The strongest day was **{{bestDay}}**.

## How we counted

Each vehicle carries a device that estimates how many people had a clear view of the wrap (no images leave the device) and reports its GPS position. We dropped {{droppedPings}} pings that failed our checks (GPS jumps, poor accuracy, duplicates) before counting. Impressions while parked are counted separately and are {{parkedShare}} of the total.
`;

export class TemplateError extends Error {}

const TOKEN = /\{\{\s*([a-zA-Z][a-zA-Z0-9]*)\s*\}\}/g;

export function templateKeys(template: string): string[] {
  return [...new Set([...template.matchAll(TOKEN)].map((m) => m[1]!))];
}

/** Fills {{key}} tokens. A token with no value is an error, never a blank. */
export function renderTemplate(template: string, values: Record<string, string>): string {
  const missing = templateKeys(template).filter((k) => !(k in values));
  if (missing.length) throw new TemplateError(`Template uses unknown fields: ${missing.join(', ')}`);
  return template.replace(TOKEN, (_, key: string) => values[key]!);
}

export interface CaseStudyStats {
  brand: string;
  campaign: string;
  market: string;
  startsAt: string;
  endsAt: string;
  impressions: number;
  movingImpressions: number;
  parkedImpressions: number;
  impressionGoal: number;
  miles: number;
  vehicles: number;
  budgetCents: number;
  topAreas: { name: string; impressions: number }[];
  bestHour: number | null;
  bestDay: string | null;
  droppedPings: number;
}

const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function laDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));
}

export function hourLabel(hour: number): string {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  const next = (hour + 1) % 24;
  const n = next % 12 === 0 ? 12 : next % 12;
  return `${h}${hour < 12 ? 'am' : 'pm'} to ${n}${next < 12 ? 'am' : 'pm'}`;
}

export function caseStudyValues(s: CaseStudyStats): Record<string, string> {
  const ratio = (part: number) => (s.impressions > 0 ? pct.format(part / s.impressions) : '0%');
  return {
    brand: s.brand,
    campaign: s.campaign,
    market: s.market,
    start: laDate(s.startsAt),
    end: laDate(s.endsAt),
    impressions: int.format(s.impressions),
    movingShare: ratio(s.movingImpressions),
    parkedShare: ratio(s.parkedImpressions),
    goal: int.format(s.impressionGoal),
    goalPct: pct.format(s.impressions / s.impressionGoal),
    miles: int.format(s.miles),
    vehicles: int.format(s.vehicles),
    cpm: s.impressions > 0 ? usd.format(s.budgetCents / 100 / (s.impressions / 1000)) : 'n/a',
    topAreas: s.topAreas.length
      ? s.topAreas.map((a, i) => `${i + 1}. **${a.name}**: ${int.format(a.impressions)} impressions`).join('\n')
      : 'Not enough located pings yet.',
    bestHour: s.bestHour === null ? 'n/a' : hourLabel(s.bestHour),
    bestDay: s.bestDay ?? 'n/a',
    droppedPings: int.format(s.droppedPings),
  };
}
