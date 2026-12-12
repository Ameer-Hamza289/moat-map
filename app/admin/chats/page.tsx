import Link from 'next/link';
import type { Filter } from 'mongodb';
import { daysAgo, escapeRegex, fmt, PAGE_SIZE, pageOf } from '@/lib/admin';
import { chats, type ChatDoc } from '@/lib/db';
import { deleteChat } from '../actions';
import { ConfirmButton } from '../client';
import { Empty, Filters, PageHeader, Pager, Panel, Table, Td, link } from '../ui';

type SP = { q?: string; range?: string; page?: string };

export default async function ChatsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const params = await searchParams;
  const page = pageOf(params.page);
  const filter: Filter<ChatDoc> = {};
  if (params.q) { const rx = { $regex: escapeRegex(params.q), $options: 'i' }; filter.$or = [{ title: rx }, { email: rx }]; }
  if (params.range) filter.updatedAt = { $gte: daysAgo(Number(params.range)) };
  const c = await chats();
  const [rows, total] = await Promise.all([
    c.aggregate<ChatDoc & { turnCount: number; credits: number }>([
      { $match: filter }, { $sort: { updatedAt: -1 } }, { $skip: (page - 1) * PAGE_SIZE }, { $limit: PAGE_SIZE },
      { $project: { title: 1, email: 1, createdAt: 1, updatedAt: 1, turnCount: { $size: { $ifNull: ['$turns', []] } }, credits: { $sum: '$turns.credits' } } },
    ]).toArray(),
    c.countDocuments(filter),
  ]);

  return (
    <>
      <PageHeader title="Chats" sub="Every saved conversation. Open one to read it; delete abusive or requested-for-removal chats." />
      <Filters base="/admin/chats" params={params} search="Search title or email…" chips={[{ name: 'range', options: [
        { value: '', label: 'All time' }, { value: '1', label: '24h' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' },
      ] }]} />
      <Panel flush>
        {rows.length === 0 ? <Empty>No chats match.</Empty> : (
          <Table head={['Title', 'User', 'Turns', 'Credits', 'Created', 'Updated', '']}>
            {rows.map((r) => (
              <tr key={r._id} className="hover:bg-[#0A1F33]/[0.02]">
                <Td className="max-w-sm"><Link className={`${link} line-clamp-1`} href={`/admin/chats/${encodeURIComponent(r._id)}`}>{r.title || 'Untitled'}</Link></Td>
                <Td><Link className="hover:underline" href={`/admin/users/${encodeURIComponent(r.email)}`}>{r.email}</Link></Td>
                <Td className="tabular-nums">{r.turnCount}</Td>
                <Td className="tabular-nums">{r.credits}</Td>
                <Td className="whitespace-nowrap">{fmt(r.createdAt)}</Td>
                <Td className="whitespace-nowrap">{fmt(r.updatedAt)}</Td>
                <Td className="text-right">
                  <form action={deleteChat}><input type="hidden" name="id" value={r._id} /><ConfirmButton message="Delete this chat? This can't be undone." className="text-xs text-red-700 hover:underline">Delete</ConfirmButton></form>
                </Td>
              </tr>
            ))}
          </Table>
        )}
        <Pager base="/admin/chats" params={params} page={page} total={total} />
      </Panel>
    </>
  );
}
