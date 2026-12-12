// Overview: headline numbers, activity trends, and what needs attention.
import Link from 'next/link';
import { auditLog, daysAgo, fmt, limits, perDay, runs, today, usd, userDirectory } from '@/lib/admin';
import { chats, feedback } from '@/lib/db';
import { stars } from '@/lib/ratings';
import { LIMITS } from '@/lib/limits';
import { getSession } from '@/lib/auth';
import { Badge, BarChart, Empty, PageHeader, Panel, Stat, link } from './ui';
import SignIn from './SignIn';

async function load() {
  const [people, totalChats, chats7, openFb, bugs, runStats, credits, chatTrend, runTrend, latestFb, failed, activity] = await Promise.all([
    userDirectory(),
    chats().then((c) => c.countDocuments()),
    chats().then((c) => c.countDocuments({ createdAt: { $gte: daysAgo(7) } })),
    feedback().then((c) => c.countDocuments({ resolvedAt: null })),
    feedback().then((c) => c.countDocuments({ resolvedAt: null, type: 'bug' })),
    runs().then((c) => c.aggregate<{ n: number; failed: number; usd: number; credits: number; ms: number }>([
      { $match: { updatedAt: { $gte: daysAgo(30) } } },
      { $group: { _id: null, n: { $sum: 1 }, failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } }, usd: { $sum: '$cost.usd.total' }, credits: { $sum: '$cost.credits' }, ms: { $avg: '$cost.ms' } } },
    ]).toArray()),
    limits().then((c) => c.findOne({ _id: `credits:*:${today()}` })),
    perDay('chats', 'createdAt', 14),
    perDay('runs', 'updatedAt', 14),
    feedback().then((c) => c.find({ resolvedAt: null }).sort({ createdAt: -1 }).limit(5).toArray()),
    runs().then((c) => c.find({ status: 'failed' }, { projection: { input: 1, error: 1, updatedAt: 1 } }).sort({ updatedAt: -1 }).limit(5).toArray()),
    auditLog().then((c) => c.find().sort({ at: -1 }).limit(6).toArray()),
  ]);
  return { people, totalChats, chats7, openFb, bugs, r: runStats[0] ?? { n: 0, failed: 0, usd: 0, credits: 0, ms: 0 }, creditsToday: credits?.v ?? 0, chatTrend, runTrend, latestFb, failed, activity };
}

export default async function Overview({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!(await getSession())?.admin) return <SignIn error={(await searchParams).error} />;
  let data: Awaited<ReturnType<typeof load>>;
  try { data = await load(); } catch (e) {
    return <><PageHeader title="Overview" /><p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">Database unavailable: {(e as Error).message}</p></>;
  }
  const { people, r } = data;
  const active7 = people.filter((p) => p.lastActive && p.lastActive >= daysAgo(7)).length;
  const capPct = Math.round((100 * data.creditsToday) / LIMITS.globalDailyCredits);

  return (
    <>
      <PageHeader title="Overview" sub="Everything at a glance. Times are UTC; daily budgets reset at midnight UTC." />

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Users" value={people.length} sub={`${active7} active in the last 7 days`} />
        <Stat label="Chats" value={data.totalChats} sub={`${data.chats7} new in the last 7 days`} />
        <Stat label="Open feedback" value={data.openFb} sub={`${data.bugs} bug reports`} tone={data.bugs ? 'warn' : undefined} />
        <Stat label="Suspended users" value={people.filter((p) => p.blocked).length} sub="Can't sign in or use the app" />
        <Stat label="Agent runs (30 days)" value={r.n} sub={`${r.failed} failed · avg ${Math.round((r.ms ?? 0) / 1000)}s`} />
        <Stat label="Failure rate (30 days)" value={r.n ? `${Math.round((100 * r.failed) / r.n)}%` : '—'} sub="Runs that ended in an error" tone={r.n && r.failed / r.n > 0.2 ? 'bad' : undefined} />
        <Stat label="Credits used today" value={`${data.creditsToday} / ${LIMITS.globalDailyCredits}`} sub={`${capPct}% of the app's daily cap`} tone={capPct >= 80 ? 'bad' : capPct >= 50 ? 'warn' : undefined} />
        <Stat label="Spend (30 days)" value={usd(r.usd)} sub={`${r.credits} Olostep credits + LLM tokens`} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="New chats per day" note="Last 14 days"><BarChart title="New chats per day, last 14 days" data={data.chatTrend} unit="chats" /></Panel>
        <Panel title="Agent runs per day" note="Last 14 days"><BarChart title="Agent runs per day, last 14 days" data={data.runTrend} unit="runs" /></Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Needs a reply" action={<Link href="/admin/feedback" className={`text-xs ${link}`}>All feedback →</Link>} flush>
          {data.latestFb.length === 0 ? <Empty>Inbox zero.</Empty> : (
            <ul className="divide-y divide-[#0A1F33]/[0.07] px-5 pb-3">
              {data.latestFb.map((f) => (
                <li key={String(f._id)} className="py-2.5">
                  <div className="flex items-center gap-2"><Badge tone={f.type === 'bug' ? 'red' : 'blue'}>{f.type ?? 'other'}</Badge><span className="truncate text-xs text-[#0A1F33]/55">{f.email}</span></div>
                  <p className="mt-1 line-clamp-2 text-sm">{f.rating ? <span className="mr-1.5 text-amber-500" aria-label={`${f.rating} of 5 stars`}>{stars(f.rating)}</span> : null}{f.message}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Recent failures" action={<Link href="/admin/runs?status=failed" className={`text-xs ${link}`}>Failed runs →</Link>} flush>
          {data.failed.length === 0 ? <Empty>No failed runs.</Empty> : (
            <ul className="divide-y divide-[#0A1F33]/[0.07] px-5 pb-3">
              {data.failed.map((x) => (
                <li key={x._id} className="py-2.5">
                  <Link href={`/admin/runs/${encodeURIComponent(x._id)}`} className={`text-sm ${link}`}>{x.input}</Link>
                  <p className="mt-0.5 line-clamp-2 text-xs text-red-700">{x.error ?? 'Unknown error'}</p>
                  <p className="text-[11px] text-[#0A1F33]/50">{fmt(x.updatedAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Admin activity" action={<Link href="/admin/audit" className={`text-xs ${link}`}>Audit log →</Link>} flush>
          {data.activity.length === 0 ? <Empty>No admin actions yet.</Empty> : (
            <ul className="divide-y divide-[#0A1F33]/[0.07] px-5 pb-3">
              {data.activity.map((a) => (
                <li key={String(a._id)} className="py-2.5 text-sm">
                  <span className="font-mono text-xs">{a.action}</span> <span className="text-[#0A1F33]/70">{a.target}</span>
                  <p className="text-[11px] text-[#0A1F33]/50">{fmt(a.at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
