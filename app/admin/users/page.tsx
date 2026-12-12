import Link from 'next/link';
import { daysAgo, fmt, PAGE_SIZE, pageOf, usd, userDirectory } from '@/lib/admin';
import { LIMITS } from '@/lib/limits';
import { Badge, Empty, Filters, PageHeader, Pager, Panel, Stat, Table, Td, link } from '../ui';

type SP = { q?: string; status?: string; page?: string };

export default async function UsersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const params = await searchParams;
  const all = await userDirectory();
  const q = params.q?.toLowerCase().trim();
  const week = daysAgo(7);
  const rows = all.filter((u) =>
    (!q || u.email.includes(q)) &&
    (params.status === 'blocked' ? u.blocked : params.status === 'active' ? !!u.lastActive && u.lastActive >= week : params.status === 'feedback' ? u.openFeedback > 0 : true));
  const page = pageOf(params.page);
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <>
      <PageHeader title="Users" sub="Everyone who has signed in and used the app. Open a user to see their chats, runs and feedback, or to suspend them." />
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total" value={all.length} />
        <Stat label="Active in 7 days" value={all.filter((u) => u.lastActive && u.lastActive >= week).length} />
        <Stat label="Connected Notion" value={all.filter((u) => u.notion).length} />
        <Stat label="Suspended" value={all.filter((u) => u.blocked).length} tone={all.some((u) => u.blocked) ? 'warn' : undefined} />
      </section>
      <Filters base="/admin/users" params={params} search="Search by email…" chips={[{ name: 'status', options: [
        { value: '', label: 'All' }, { value: 'active', label: 'Active 7d' }, { value: 'feedback', label: 'Has open feedback' }, { value: 'blocked', label: 'Suspended' },
      ] }]} />
      <Panel flush>
        {shown.length === 0 ? <Empty>No users match.</Empty> : (
          <Table head={['User', 'Status', 'Chats', 'Runs', 'Credits today', 'Spend', 'Feedback', 'Last active']}>
            {shown.map((u) => (
              <tr key={u.email} className="hover:bg-[#0A1F33]/[0.02]">
                <Td><Link className={link} href={`/admin/users/${encodeURIComponent(u.email)}`}>{u.email}</Link>{u.notion && <span className="ml-2"><Badge>Notion</Badge></span>}</Td>
                <Td>{u.blocked ? <Badge tone="red">Suspended</Badge> : <Badge tone="green">Active</Badge>}</Td>
                <Td className="tabular-nums">{u.chats}</Td>
                <Td className="tabular-nums">{u.runs}</Td>
                <Td className={`tabular-nums ${u.creditsToday >= LIMITS.userDailyCredits ? 'font-medium text-red-700' : ''}`}>{u.creditsToday} / {LIMITS.userDailyCredits}</Td>
                <Td className="tabular-nums">{usd(u.spend)}</Td>
                <Td className="tabular-nums">{u.feedback}{u.openFeedback > 0 && <span className="ml-1 text-xs text-amber-700">({u.openFeedback} open)</span>}</Td>
                <Td className="whitespace-nowrap text-[#0A1F33]/70">{fmt(u.lastActive)}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pager base="/admin/users" params={params} page={page} total={rows.length} />
      </Panel>
    </>
  );
}
