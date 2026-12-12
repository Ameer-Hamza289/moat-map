// lib/ratings: summary used by the admin feedback page, and the star string.
import { describe, expect, it } from 'vitest';
import { RATING_COUNTS_PIPELINE, stars, summarizeRatings } from '@/lib/ratings';

describe('summarizeRatings', () => {
  it('returns no average when nobody rated', () => {
    expect(summarizeRatings([])).toEqual({ count: 0, average: null, dist: [0, 0, 0, 0, 0] });
  });

  it('counts, averages to one decimal and builds the 1-5 distribution', () => {
    // 2x5, 1x4, 1x1 -> (10 + 4 + 1) / 4 = 3.75 -> 3.8
    expect(summarizeRatings([{ _id: 5, n: 2 }, { _id: 4, n: 1 }, { _id: 1, n: 1 }])).toEqual({ count: 4, average: 3.8, dist: [1, 0, 0, 1, 2] });
  });

  it('ignores out-of-range, fractional and missing star values', () => {
    expect(summarizeRatings([{ _id: 0, n: 3 }, { _id: 6, n: 3 }, { _id: 2.5, n: 3 }, { _id: null, n: 9 }, { _id: 3, n: 2 }]))
      .toEqual({ count: 2, average: 3, dist: [0, 0, 2, 0, 0] });
  });

  it('only aggregates feedback that has a valid rating', () => {
    expect(RATING_COUNTS_PIPELINE[0]).toEqual({ $match: { rating: { $gte: 1, $lte: 5 } } });
  });
});

describe('stars', () => {
  it.each([[1, '★☆☆☆☆'], [3, '★★★☆☆'], [5, '★★★★★'], [9, '★★★★★'], [0, '☆☆☆☆☆']])('%d -> %s', (n, s) => {
    expect(stars(n)).toBe(s);
  });
});
