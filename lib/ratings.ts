// Star ratings (1-5) users attach to feedback, and the admin summary of them.
export const RATING_MAX = 5;

/** Mongo pipeline: one row per star value, for feedback that has a rating. */
export const RATING_COUNTS_PIPELINE = [
  { $match: { rating: { $gte: 1, $lte: RATING_MAX } } },
  { $group: { _id: '$rating', n: { $sum: 1 } } },
];

export type RatingSummary = { count: number; average: number | null; dist: number[] }; // dist[0] = 1 star … dist[4] = 5 stars

/** Turn per-star counts into a count, an average rounded to 0.1 (null when nobody rated) and a 1..5 distribution. Ignores bad values. */
export function summarizeRatings(rows: { _id: unknown; n: number }[]): RatingSummary {
  const dist = Array<number>(RATING_MAX).fill(0);
  for (const r of rows) {
    const star = Number(r._id);
    if (Number.isInteger(star) && star >= 1 && star <= RATING_MAX && r.n > 0) dist[star - 1] += r.n;
  }
  const count = dist.reduce((a, b) => a + b, 0);
  const sum = dist.reduce((a, n, i) => a + n * (i + 1), 0);
  return { count, average: count ? Math.round((sum / count) * 10) / 10 : null, dist };
}

/** "★★★★☆" for a 1-5 rating. */
export const stars = (rating: number) => {
  const n = Math.max(0, Math.min(RATING_MAX, Math.round(rating)));
  return '★'.repeat(n) + '☆'.repeat(RATING_MAX - n);
};
