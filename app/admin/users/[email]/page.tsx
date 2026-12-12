import Link from 'next/link';
import { auditLog, fmt, limits, runs, today, usd } from '@/lib/admin';
import { chats, feedback, users } from '@/lib/db';
import { LIMITS } from '@/lib/limits';
import { blockUser, deleteUserChats, releaseLock, resetUserQuota, unblockUser } from '../../actions';
import { ConfirmButton } from '../../client';
import { Badge, Empty, PageHeader, Panel, Stat, Table, Td, btn, btnDanger, link, statusTone } from '../../ui';

export default async function UserPage({ params }: { params: Promise<{ email: string }> }) {
  const email = decodeURIComponent((await params).email).toLowerCase();
  const [doc, chatRows, chatCount, fbRows, runRows, runAgg, credits, lock, history] = await Promise.all([
    users().then((c) => c.findOne({ _id: email })),
    chats().then((c) => c.find({ email }, { projection: { title: 1, updatedAt: 1, createdAt: 1 } }).sort({ updatedAt: -1 }).limit(20).toArray()),
    chats().then((c) => c.countDocuments({ email })),
    feedback().then((c) => c.find({ email }).sort({ createdAt: -1 }).limit(20).toArray()),
    runs().then((c) => c.find({ owner: email }, { projection: { input: 1, kind: 1, status: 1, updatedAt: 1, cost: 1 } }).sort({ updatedAt: -1 }).limit(10).toArray()),
    runs().then((c) => c.aggregate<{ n: number; credits: number; usd: number }>([{ $match: { owner: email } }, { $group: { _id: null, n: { $sum: 1 }, credits: { $sum: '$cost.credits' }, usd: { $sum: '$cost.usd.total' } } }]).toArray()),
    limits().then((c) => c.findOne({ _id: `credits:${email}:${today()}` })),
    limits().then((c) => c.findOne({ _id: `lock:${email}`, exp: { $gt: new Date() } })),
    auditLog().then((c) => c.find({ target: email }).sort({ at: -1 }).limit(10).toArray()),
  ]);
  const r = runAgg[0] ?? { n: 0, credits: 0, usd: 0 };
  const hidden = <input type="hidden" name="email" value={email} />;

  return (
    <>
      <p className="text-sm"><Link href="/admin/users" className={link}>← Users</Link></p>
      <PageHeader title={email} sub={<>{doc?.blocked ? <Badge tone="red">Suspended since {fmt(doc.blockedAt)}</Badge> : <Badge tone="green">Active</Badge>} {doc?.notion && <Badge>Notion connected</Badge>}</>}>
        {doc?.blocked ? (
          <form action={unblockUser}>{hidden}<button className={btn}>Restore access</button></form>
        ) : (
          <form action={blockUser} className="flex gap-2">{hidden}
            <input name="reason" placeholder="Reason (optional)" aria-label="Reason for suspending" className="rounded-lg border border-[#0A1F33]/15 px-3 py-1.5 text-xs" />
            <ConfirmButton message={`Suspend ${email}? They are signed out and can't sign back in until restored.`} className={btnDanger}>Suspend user</ConfirmButton>
          </form>
        )}
      </PageHeader>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Chats" value={chatCount} />
        <Stat label="Agent runs" value={r.n} sub={`${r.credits} credits`} />
        <Stat label="Spend" value={usd(r.usd)} />
        <Stat label="Credits today" value={`${credits?.v ?? 0} / ${LIMITS.userDailyCredits}`} sub={lock ? 'A run is in progress' : 'No run in progress'} tone={(credits?.v ?? 0) >= LIMITS.userDailyCredits ? 'bad' : undefined} />
      </section>

      <Panel title="Quota" note="Daily budget resets at midnight UTC">
        <div className="flex flex-wrap gap-2">
          <form action={resetUserQuota}>{hidden}<button className={btn} disabled={!credits}>Reset today&apos;s credits</button></form>
          <form action={releaseLock}>{hidden}<button className={btn} disabled={!lock}>Release stuck run lock</button></form>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Chats" note={chatCount > 20 ? `Latest 20 of ${chatCount}` : undefined} flush
          action={chatCount > 0 && <form action={deleteUserChats}>{hidden}<ConfirmButton message={`Delete all ${chatCount} chats of ${email}? This can't be undone.`} className={btnDanger}>Delete all</ConfirmButton></form>}>
          {chatRows.length === 0 ? <Empty>No chats.</Empty> : (
            <Table head={['Title', 'Updated']}>
              {chatRows.map((c) => <tr key={c._id}><Td><Link className={link} href={`/admin/chats/${encodeURIComponent(c._id)}`}>{c.title || 'Untitled'}</Link></Td><Td className="whitespace-nowrap">{fmt(c.updatedAt)}</Td></tr>)}
            </Table>
          )}
        </Panel>
        <Panel title="Agent runs" note="Latest 10" flush>
          {runRows.length === 0 ? <Empty>No recorded runs.</Empty> : (
            <Table head={['Input', 'Status', 'Cost', 'When']}>
              {runRows.map((x) => <tr key={x._id}><Td><Link className={link} href={`/admin/runs/${encodeURIComponent(x._id)}`}>{x.input}</Link></Td><Td><Badge tone={statusTone(x.status)}>{x.status ?? '—'}</Badge></Td><Td>{usd(x.cost?.usd.total)}</Td><Td className="whitespace-nowrap">{fmt(x.updatedAt)}</Td></tr>)}
            </Table>
          )}
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Feedback" flush>
          {fbRows.length === 0 ? <Empty>No feedback.</Empty> : (
            <ul className="divide-y divide-[#0A1F33]/[0.07] px-5 pb-3">
              {fbRows.map((f) => (
                <li key={String(f._id)} className="py-2.5">
                  <div className="flex items-center gap-2"><Badge tone={f.type === 'bug' ? 'red' : 'blue'}>{f.type ?? 'other'}</Badge>{f.resolvedAt ? <Badge tone="green">Resolved</Badge> : <Badge tone="amber">Open</Badge>}<span className="text-xs text-[#0A1F33]/50">{fmt(f.createdAt)}</span></div>
                  <p className="mt-1 whitespace-pre-wrap text-sm">{f.message}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Admin history" note="Actions taken on this user" flush>
          {history.length === 0 ? <Empty>None.</Empty> : (
            <Table head={['Action', 'By', 'When']}>
              {history.map((a) => <tr key={String(a._id)}><Td><span className="font-mono text-xs">{a.action}</span>{a.detail && <p className="text-xs text-[#0A1F33]/60">{a.detail}</p>}</Td><Td>{a.admin}</Td><Td className="whitespace-nowrap">{fmt(a.at)}</Td></tr>)}
            </Table>
          )}
        </Panel>
      </div>
    </>
  );
}
