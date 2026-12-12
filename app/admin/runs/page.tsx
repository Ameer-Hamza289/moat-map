import Link from 'next/link';
import type { Filter } from 'mongodb';
import { escapeRegex, fmt, PAGE_SIZE, pageOf, runs, secs, usd, type RunDoc } from '@/lib/admin';
import { Badge, Empty, Filters, PageHeader, Pager, Panel, Table, Td, link, statusTone } from '../ui';

type SP = { q?: string; status?: string; page?: string };

export default async function RunsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const params = await searchParams;
  const page = pageOf(params.page);
  const filter: Filter<RunDoc> = {};
  if (params.status) filter.status = params.status;
  if (params.q) { const rx = { $regex: escapeRegex(params.q), $options: 'i' }; filter.$or = [{ input: rx }, { owner: rx }, { _id: rx }]; }
  const c = await runs();
  const [rows, total] = await Promise.all([
    c.find(filter, { projection: { spans: 0 } }).sort({ updatedAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).toArray(),
    c.countDocuments(filter),
  ]);

  return (
    <>
      <PageHeader title="Runs & logs" sub="Every strategy, web research and company research run with its cost, and a step-by-step log of each web and model call. Kept 30 days." />
      <Filters base="/admin/runs" params={params} search="Search input, user or run id…" chips={[{ name: 'status', options: [
        { value: '', label: 'All' }, { value: 'ok', label: 'Succeeded' }, { value: 'failed', label: 'Failed' }, { value: 'aborted', label: 'Stopped' },
      ] }]} />
      <Panel flush>
        {rows.length === 0 ? <Empty>No runs match.</Empty> : (
          <Table head={['Input', 'User', 'Status', 'Credits', 'LLM tokens', 'Cost', 'Duration', 'When']}>
            {rows.map((r) => (
              <tr key={r._id} className="hover:bg-[#0A1F33]/[0.02]">
                <Td className="max-w-xs"><Link className={`${link} line-clamp-1`} href={`/admin/runs/${encodeURIComponent(r._id)}`}>{r.input}</Link>{r.kind !== 'strategy' && <span className="text-xs text-[#0A1F33]/45"> · {r.kind === 'agent' ? 'web research' : `${r.kind} research`}</span>}{r.error && <p className="line-clamp-1 text-xs text-red-700" title={r.error}>{r.error}</p>}</Td>
                <Td>{r.owner ? <Link className="hover:underline" href={`/admin/users/${encodeURIComponent(r.owner)}`}>{r.owner}</Link> : <span className="text-[#0A1F33]/45">CLI / unknown</span>}</Td>
                <Td><Badge tone={statusTone(r.status)}>{r.status ?? '—'}</Badge></Td>
                <Td className="tabular-nums">{r.cost?.credits ?? 0} / {r.cost?.creditCap ?? '—'}</Td>
                <Td className="tabular-nums">{((r.cost?.inTokens ?? 0) + (r.cost?.outTokens ?? 0)).toLocaleString()}</Td>
                <Td className="tabular-nums">{usd(r.cost?.usd.total)}</Td>
                <Td className="tabular-nums">{secs(r.cost?.ms)}</Td>
                <Td className="whitespace-nowrap">{fmt(r.updatedAt)}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pager base="/admin/runs" params={params} page={page} total={total} />
      </Panel>
    </>
  );
}
