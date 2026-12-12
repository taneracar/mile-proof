import { caseStudyValues, DEFAULT_TEMPLATE, hourLabel, renderTemplate, TemplateError, templateKeys, type CaseStudyStats } from '../src/index.ts';

const stats: CaseStudyStats = {
  brand: 'Acme',
  campaign: 'Spring',
  market: 'Los Angeles',
  startsAt: '2026-12-01T08:00:00Z',
  endsAt: '2026-12-08T08:00:00Z',
  impressions: 250_000,
  movingImpressions: 200_000,
  parkedImpressions: 50_000,
  impressionGoal: 200_000,
  miles: 1234.6,
  vehicles: 6,
  budgetCents: 1_000_000,
  topAreas: [{ name: 'Venice', impressions: 90_000 }],
  bestHour: 17,
  bestDay: 'Friday, Dec 5',
  droppedPings: 12,
};

describe('case study template', () => {
  it('provides a value for every field the default template uses', () => {
    const values = caseStudyValues(stats);
    expect(templateKeys(DEFAULT_TEMPLATE).filter((k) => !(k in values))).toEqual([]);
  });

  it('formats the numbers a brand reads', () => {
    const v = caseStudyValues(stats);
    expect(v).toMatchObject({
      impressions: '250,000',
      goalPct: '125%',
      movingShare: '80%',
      parkedShare: '20%',
      miles: '1,235',
      cpm: '$40.00',
      bestHour: '5pm to 6pm',
      start: 'Dec 1, 2026',
      end: 'Dec 8, 2026',
    });
  });

  it('copes with a campaign that has no data yet', () => {
    const v = caseStudyValues({ ...stats, impressions: 0, movingImpressions: 0, parkedImpressions: 0, topAreas: [], bestHour: null, bestDay: null });
    expect(v).toMatchObject({ cpm: 'n/a', movingShare: '0%', bestHour: 'n/a', topAreas: 'Not enough located pings yet.' });
  });

  it('fills tokens, allows spaces inside braces and fails loudly on unknown ones', () => {
    expect(renderTemplate('Hi {{ name }} / {{name}}', { name: 'Ana' })).toBe('Hi Ana / Ana');
    expect(() => renderTemplate('{{a}} {{b}}', { a: '1' })).toThrow(TemplateError);
  });

  it('labels hours across noon and midnight', () => {
    expect(hourLabel(0)).toBe('12am to 1am');
    expect(hourLabel(11)).toBe('11am to 12pm');
    expect(hourLabel(12)).toBe('12pm to 1pm');
    expect(hourLabel(23)).toBe('11pm to 12am');
  });
});
