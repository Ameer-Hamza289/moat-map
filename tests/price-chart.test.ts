import { describe, expect, it } from 'vitest';
import { priceSeries, startingPrice } from '../app/analyze/brief-data';

describe('startingPrice', () => {
  it('skips card fees and revenue tiers', () => {
    expect(startingPrice(['$0.30', '$4', '$4.60', '$15K', '$43.00'])).toEqual({ value: 4, currency: '$' });
  });
  it('is null with no usable price', () => {
    expect(startingPrice([])).toBeNull();
    expect(startingPrice(['$0.30'])).toBeNull();
  });
});

describe('priceSeries', () => {
  it('one sorted series per competitor, pricing pages only, single currency', () => {
    const s = priceSeries([
      { competitor: 'A', pages: [
        { kind: 'pricing', at: '2025-06-01', prices: ['$6', '$20'], n: 2 },
        { kind: 'home', at: '2024-01-01', prices: ['$1'] },
        { kind: 'pricing', at: '2024-01-01', prices: ['$5'], n: 1 },
        { kind: 'pricing', at: '2024-06-01', prices: ['€9'] },
      ] },
      { competitor: 'B', pages: [{ kind: 'pricing', at: '2024-01-01', prices: [] }] },
    ]);
    expect(s).toEqual([{ competitor: 'A', currency: '$', points: [{ at: '2024-01-01', value: 5, n: 1 }, { at: '2025-06-01', value: 6, n: 2 }] }]);
  });
});
