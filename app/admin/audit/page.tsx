import type { Filter } from 'mongodb';
import { auditLog, escapeRegex, fmt, PAGE_SIZE, pageOf, type AuditDoc } from '@/lib/admin';
import { Badge, Empty, Filters, PageHeader, Pager, Panel, Table, Td } from '../ui';

type SP = { q?: string; area?: string; page?: string };

export default async function AuditPage({ searchParams }: { searchParams: Promise<SP> }) {
  const params = await searchParams;
  const page = pageOf(params.page);
  const filter: Filter<AuditDoc> = {};
  if (params.area) filter.action = { $regex: `^${escapeRegex(params.area)}\\.` };
  if (params.q) { const rx = { $regex: escapeRegex(params.q), $options: 'i' }; filter.$or = [{ target: rx }, { detail: rx }, { action: rx }]; }
  const c = await auditLog();
  const [rows, total] = await Promise.all([c.find(filter).sort({ at: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).toArray(), c.countDocuments(filter)]);

  return (
    <>
      <PageHeader title="Audit log" sub="Every change made from this console: who did it, to what, and when." />
      <Filters base="/admin/audit" params={params} search="Search target or detail…" chips={[{ name: 'area', options: [
        { value: '', label: 'All' }, { value: 'user', label: 'Users' }, { value: 'feedback', label: 'Feedback' }, { value: 'chat', label: 'Chats' }, { value: 'usage', label: 'Usage' },
      ] }]} />
      <Panel flush>
        {rows.length === 0 ? <Empty>No admin actions recorded.</Empty> : (
          <Table head={['When', 'Action', 'Target', 'Detail', 'By']}>
            {rows.map((a) => (
              <tr key={String(a._id)}>
                <Td className="whitespace-nowrap">{fmt(a.at)}</Td>
                <Td><Badge tone={/delete|suspend/.test(a.action) ? 'red' : 'gray'}><span className="font-mono">{a.action}</span></Badge></Td>
                <Td className="break-all">{a.target}</Td>
                <Td className="text-[#0A1F33]/70">{a.detail ?? '—'}</Td>
                <Td>{a.admin}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pager base="/admin/audit" params={params} page={page} total={total} />
      </Panel>
    </>
  );
}
