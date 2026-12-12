import Link from 'next/link';
import type { Filter } from 'mongodb';
import { escapeRegex, fmt, PAGE_SIZE, pageOf } from '@/lib/admin';
import { feedback, FEEDBACK_TYPES, type FeedbackDoc } from '@/lib/db';
import { RATING_COUNTS_PIPELINE, stars, summarizeRatings } from '@/lib/ratings';
import { deleteFeedback, reopenFeedback, resolveFeedback } from '../actions';
import { ConfirmButton } from '../client';
import { Badge, Empty, Filters, PageHeader, Pager, Panel, Stat, btn, link } from '../ui';

type SP = { q?: string; status?: string; type?: string; rating?: string; page?: string };

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<SP> }) {
  const params = await searchParams;
  const status = params.status ?? 'open';
  const page = pageOf(params.page);
  const filter: Filter<FeedbackDoc> = {};
  if (status === 'open') filter.resolvedAt = null;
  if (status === 'resolved') filter.resolvedAt = { $type: 'date' };
  if (params.type) filter.type = params.type as FeedbackDoc['type'];
  if (params.rating === 'rated') filter.rating = { $gte: 1 };
  if (params.rating === 'low') filter.rating = { $gte: 1, $lte: 2 };
  if (params.q) { const rx = { $regex: escapeRegex(params.q), $options: 'i' }; filter.$or = [{ message: rx }, { email: rx }]; }
  const c = await feedback();
  const [rows, total, counts, ratingRows] = await Promise.all([
    c.find(filter).sort({ createdAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).toArray(),
    c.countDocuments(filter),
    c.aggregate<{ _id: string | null; open: number; all: number }>([{ $group: { _id: '$type', all: { $sum: 1 }, open: { $sum: { $cond: [{ $ifNull: ['$resolvedAt', false] }, 0, 1] } } } }]).toArray(),
    c.aggregate<{ _id: number; n: number }>(RATING_COUNTS_PIPELINE).toArray(),
  ]);
  const ratings = summarizeRatings(ratingRows);
  const count = (t: string) => counts.find((x) => (x._id ?? 'other') === t)?.open ?? 0;
  const params2 = { ...params, status };

  return (
    <>
      <PageHeader title="Feedback" sub="What users sent from the in-app Feedback dialog. Resolve items as you handle them." />
      <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Average rating" value={ratings.average === null ? '–' : `${ratings.average.toFixed(1)} / 5`}
          sub={ratings.count ? `${ratings.count} rating${ratings.count > 1 ? 's' : ''} · ${ratings.dist.map((n, i) => `${i + 1}★ ${n}`).reverse().join(' · ')}` : 'No ratings yet'}
          tone={ratings.average !== null && ratings.average < 3 ? 'warn' : undefined} />
        {FEEDBACK_TYPES.map((t) => <Stat key={t} label={`Open · ${t}`} value={count(t)} tone={t === 'bug' && count(t) ? 'warn' : undefined} />)}
      </section>
      <Filters base="/admin/feedback" params={params2} search="Search message or email…" chips={[
        { name: 'status', options: [{ value: 'open', label: 'Open' }, { value: 'resolved', label: 'Resolved' }, { value: 'all', label: 'All' }] },
        { name: 'type', options: [{ value: '', label: 'Any type' }, ...FEEDBACK_TYPES.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))] },
        { name: 'rating', options: [{ value: '', label: 'Any rating' }, { value: 'rated', label: 'Rated' }, { value: 'low', label: '1-2 stars' }] },
      ]} />
      <Panel flush>
        {rows.length === 0 ? <Empty>{status === 'open' ? 'Inbox zero. Nothing waiting.' : 'No feedback matches.'}</Empty> : (
          <ul className="divide-y divide-[#0A1F33]/[0.07]">
            {rows.map((f) => {
              const hidden = <input type="hidden" name="id" value={String(f._id)} />;
              return (
                <li key={String(f._id)} className="flex flex-wrap items-start gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={f.type === 'bug' ? 'red' : f.type === 'feature' ? 'blue' : 'gray'}>{f.type ?? 'other'}</Badge>
                      {f.rating ? <span className="text-sm tracking-tight text-amber-500" title={`${f.rating} of 5`} aria-label={`${f.rating} of 5 stars`}>{stars(f.rating)}</span> : null}
                      {f.resolvedAt ? <Badge tone="green">Resolved {fmt(f.resolvedAt)}</Badge> : <Badge tone="amber">Open</Badge>}
                    </div>
                    {f.message && <p className="mt-2 whitespace-pre-wrap text-sm">{f.message}</p>}
                    <p className="mt-1.5 text-xs text-[#0A1F33]/55">
                      <Link className={link} href={`/admin/users/${encodeURIComponent(f.email)}`}>{f.email}</Link> · {fmt(f.createdAt)}{f.page ? ` · from ${f.page}` : ''}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {f.resolvedAt
                      ? <form action={reopenFeedback}>{hidden}<button className={btn}>Reopen</button></form>
                      : <form action={resolveFeedback}>{hidden}<button className={btn}>Resolve</button></form>}
                    <a className={btn} href={`mailto:${f.email}?subject=${encodeURIComponent('About your feedback')}`}>Reply</a>
                    <form action={deleteFeedback}>{hidden}<ConfirmButton message="Delete this feedback permanently?" className={`${btn} text-red-700`}>Delete</ConfirmButton></form>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <Pager base="/admin/feedback" params={params2} page={page} total={total} />
      </Panel>
    </>
  );
}
