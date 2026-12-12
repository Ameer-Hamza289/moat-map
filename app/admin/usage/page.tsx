import Link from 'next/link';
import { daysAgo, fmt, limits, today } from '@/lib/admin';
import { LIMITS } from '@/lib/limits';
import { releaseLock, resetUserQuota } from '../actions';
import { Badge, Empty, PageHeader, Panel, Stat, Table, Td, btn, link } from '../ui';

const userOf = (id: string, prefix: string, suffix = '') => id.slice(prefix.length, suffix ? -suffix.length : undefined);

export default async function UsagePage() {
  const t = today();
  const yesterday = daysAgo(1).toISOString().slice(0, 10);
  const minute = Math.floor(Date.now() / 60000);
  const rows = await (await limits()).find({ exp: { $gt: new Date() } }).toArray();

  const credits = (day: string) => rows.filter((r) => r._id.startsWith('credits:') && !r._id.startsWith('credits:*:') && r._id.endsWith(`:${day}`))
    .map((r) => ({ email: userOf(r._id, 'credits:', `:${day}`), v: r.v })).sort((a, b) => b.v - a.v);
  const global = (day: string) => rows.find((r) => r._id === `credits:*:${day}`)?.v ?? 0;
  const todayUsers = credits(t);
  const yUsers = new Map(credits(yesterday).map((u) => [u.email, u.v]));
  const locks = rows.filter((r) => r._id.startsWith('lock:')).map((r) => ({ email: userOf(r._id, 'lock:'), exp: r.exp }));
  const rateNow = rows.filter((r) => r._id.startsWith('rate:') && (r._id.endsWith(`:${minute}`) || r._id.endsWith(`:${minute - 1}`)))
    .map((r) => ({ email: r._id.split(':').slice(1, -1).join(':'), v: r.v })).filter((r) => r.v > 1).sort((a, b) => b.v - a.v);
  const lockedIps = rows.filter((r) => r._id.startsWith('adminlogin:') && r.v > 5).map((r) => ({ ip: r._id.split(':').slice(1, -1).join(':'), v: r.v, exp: r.exp }));
  const pct = Math.round((100 * global(t)) / LIMITS.globalDailyCredits);

  return (
    <>
      <PageHeader title="Usage & limits" sub="Live research budget, per-user quotas, rate limits and run locks. Budgets reset at midnight UTC." />
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="App credits today" value={`${global(t)} / ${LIMITS.globalDailyCredits}`} sub={`${pct}% of the daily cap`} tone={pct >= 80 ? 'bad' : pct >= 50 ? 'warn' : undefined} />
        <Stat label="App credits yesterday" value={global(yesterday)} />
        <Stat label="Users spending today" value={todayUsers.length} sub={`${todayUsers.filter((u) => u.v >= LIMITS.userDailyCredits).length} hit their cap`} />
        <Stat label="Runs in progress" value={locks.length} />
      </section>

      <Panel title="Daily app budget">
        <div className="h-3 overflow-hidden rounded-full bg-[#0A1F33]/[0.07]" role="progressbar" aria-valuenow={global(t)} aria-valuemin={0} aria-valuemax={LIMITS.globalDailyCredits} aria-label="App credits used today">
          <div className={`h-full rounded-full ${pct >= 80 ? 'bg-red-600' : 'bg-[#1D9BF0]'}`} style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
        <p className="mt-2 text-xs text-[#0A1F33]/60">{LIMITS.globalDailyCredits - global(t)} credits left today. When it runs out, every user sees &ldquo;The app has used its research budget for today.&rdquo;</p>
      </Panel>

      <Panel title="Credits by user today" note={`Cap ${LIMITS.userDailyCredits} per user`} flush>
        {todayUsers.length === 0 ? <Empty>No credits spent today.</Empty> : (
          <Table head={['User', 'Today', 'Yesterday', 'Used', '']}>
            {todayUsers.map((u) => (
              <tr key={u.email}>
                <Td><Link className={link} href={`/admin/users/${encodeURIComponent(u.email)}`}>{u.email}</Link></Td>
                <Td className="tabular-nums">{u.v} / {LIMITS.userDailyCredits}</Td>
                <Td className="tabular-nums">{yUsers.get(u.email) ?? 0}</Td>
                <Td className="w-40"><div className="h-1.5 rounded-full bg-[#0A1F33]/[0.07]"><div className={`h-full rounded-full ${u.v >= LIMITS.userDailyCredits ? 'bg-red-600' : 'bg-[#1D9BF0]'}`} style={{ width: `${Math.min(100, (100 * u.v) / LIMITS.userDailyCredits)}%` }} /></div></Td>
                <Td className="text-right"><form action={resetUserQuota}><input type="hidden" name="email" value={u.email} /><button className={btn}>Reset</button></form></Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Runs in progress" note={`Auto-released after ${LIMITS.lockSeconds}s`} flush>
          {locks.length === 0 ? <Empty>None right now.</Empty> : (
            <ul className="divide-y divide-[#0A1F33]/[0.07] px-5 pb-3">
              {locks.map((l) => (
                <li key={l.email} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <div><p>{l.email}</p><p className="text-xs text-[#0A1F33]/50">frees at {fmt(l.exp)}</p></div>
                  <form action={releaseLock}><input type="hidden" name="email" value={l.email} /><button className={btn}>Release</button></form>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Requests this minute" note={`Limit ${LIMITS.perMinute}/min`} flush>
          {rateNow.length === 0 ? <Empty>Quiet.</Empty> : (
            <ul className="divide-y divide-[#0A1F33]/[0.07] px-5 pb-3">
              {rateNow.map((r) => <li key={r.email} className="flex justify-between py-2.5 text-sm"><span>{r.email}</span>{r.v > LIMITS.perMinute ? <Badge tone="red">{r.v} · throttled</Badge> : <span className="tabular-nums">{r.v}</span>}</li>)}
            </ul>
          )}
        </Panel>
        <Panel title="Blocked admin sign-ins" note="5 failed tries locks an IP for 15 min" flush>
          {lockedIps.length === 0 ? <Empty>No lockouts.</Empty> : (
            <ul className="divide-y divide-[#0A1F33]/[0.07] px-5 pb-3">
              {lockedIps.map((l) => <li key={l.ip + l.exp} className="flex justify-between py-2.5 text-sm"><span className="font-mono text-xs">{l.ip}</span><span className="text-xs">{l.v} tries · until {fmt(l.exp)}</span></li>)}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
