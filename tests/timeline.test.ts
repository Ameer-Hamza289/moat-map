import { describe, expect, it } from 'vitest';
import { priceRange, timelinePeriods } from '../app/analyze/brief-data';

const ev = (what: string, kind: string, n = 1, since = '2023-01-01', at = '2025-06-01') => ({ at, since, kind, what, n });

describe('timelinePeriods', () => {
  it('groups by window, parses each kind and merges term mentions', () => {
    const [p, older] = timelinePeriods([
      ev('Stops mentioning credits on the home page', 'term', 37),
      ev('Homepage headline: "Old one" → "New one"', 'headline', 37),
      ev('Pricing page prices changed: $1, $5, $58.50 → $2, $5, $65.00 (new: $2, $65.00) (gone: $1, $58.50)', 'price', 39),
      ev('Free plan no longer on the pricing page', 'free_tier', 39),
      ev('Plans added: (Included!), Satisfaction guarantee; removed: Select', 'plans', 39),
      ev('Starts mentioning per seat on the pricing page', 'term', 39),
      ev('Stops mentioning workflows on the home page', 'term', 37),
      ev('Plans removed: Basic', 'plans', 2, '2022-01-01', '2022-06-01'),
      ev('Stops mentioning API on the pricing page', 'term', 39, '2023-01-09', '2025-06-03'),
    ]);
    expect(p.since).toBe('2023-01-01');
    expect(p.changes.map((c) => c.type)).toEqual(['price', 'headline', 'plans', 'text', 'terms']);
    expect(p.changes[0]).toMatchObject({ from: ['$1', '$5', '$58.50'], to: ['$2', '$5', '$65.00'], added: ['$2', '$65.00'], removed: ['$1', '$58.50'], n: 39 });
    expect(p.changes[1]).toMatchObject({ from: 'Old one', to: 'New one' });
    expect(p.changes[2]).toMatchObject({ added: ['(Included!)', 'Satisfaction guarantee'], removed: ['Select'] });
    expect(p.changes[3]).toMatchObject({ label: 'Free plan', text: 'Free plan no longer on the pricing page' });
    expect(p.changes[4]).toEqual({ type: 'terms', started: ['per seat'], stopped: ['credits', 'workflows', 'API'], n: [37, 39] });
    expect(older.changes[0]).toMatchObject({ type: 'plans', added: [], removed: ['Basic'] });
  });

  it('keeps sentences it cannot parse as text', () => {
    expect(timelinePeriods([ev('Sitemap gained 3 sections since 2024-01-01: /blog', 'paths')])[0].changes[0]).toMatchObject({ type: 'text', label: 'Site' });
  });
});

describe('priceRange', () => {
  it('sorts by amount, not text', () => {
    expect(priceRange(['$10', '$2.10', '$65.00'])).toBe('$2.10–$65.00');
    expect(priceRange(['$4'])).toBe('$4');
  });
});
