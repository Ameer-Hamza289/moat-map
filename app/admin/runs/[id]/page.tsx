import Link from 'next/link';
import { notFound } from 'next/navigation';
import { fmt, runs, secs, usd, type RunDoc } from '@/lib/admin';
import { Badge, Empty, PageHeader, Panel, Stat, Table, Td, link, statusTone } from '../../ui';

type Span = NonNullable<RunDoc['spans']>[number];

/** One readable line per logged call. */
function describe(s: Span): string {
  const x = s as Record<string, any>;
  switch (s.kind) {
    case 'olostep': return `${x.endpoint} · ${x.credits} credits${x.cached ? ' · cached' : ''}`;
    case 'llm': return `${x.provider}/${x.model} · ${x.inTokens} in / ${x.outTokens} out${x.retries ? ` · ${x.retries} retries` : ''}${x.json ? ' · json' : ''}`;
    case 'schema': return `${x.name} · ${x.ok ? 'valid' : 'invalid'}${x.repaired ? ' (repaired)' : ''}${x.issues ? ` · ${x.issues} issues` : ''}`;
    case 'guard': return `${x.flags} injection phrases removed from ${x.source}`;
    default: return '';
  }
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id);
  const run = await (await runs()).findOne({ _id: id });
  if (!run) notFound();
  const c = run.cost;
  const spans = run.spans ?? [];
  const errors = spans.filter((s) => s.ok === false).length;

  return (
    <>
      <p className="text-sm"><Link href="/admin/runs" className={link}>← Runs & logs</Link></p>
      <PageHeader title={run.input} sub={<><Badge tone={statusTone(run.status)}>{run.status ?? 'unknown'}</Badge> <span className="font-mono text-xs">{run._id}</span> · {fmt(run.updatedAt)}{run.owner && <> · <Link className={link} href={`/admin/users/${encodeURIComponent(run.owner)}`}>{run.owner}</Link></>}</>} />
      {run.error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{run.error}</p>}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Cost" value={usd(c?.usd.total)} sub={`Olostep ${usd(c?.usd.olostep)} · LLM ${usd(c?.usd.llm)}`} />
        <Stat label="Credits" value={`${c?.credits ?? 0} / ${c?.creditCap ?? '—'}`} sub={`${c?.olostepCalls ?? 0} calls, ${c?.cachedCalls ?? 0} cached`} />
        <Stat label="LLM" value={`${c?.llmCalls ?? 0} calls`} sub={`${(c?.inTokens ?? 0).toLocaleString()} in / ${(c?.outTokens ?? 0).toLocaleString()} out · ${c?.llmRetries ?? 0} retries`} />
        <Stat label="Duration" value={secs(c?.ms)} sub={`${spans.length} log entries · ${errors} errors`} tone={errors ? 'warn' : undefined} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Cost by step" flush>
          {!c?.byStep.length ? <Empty>No steps recorded.</Empty> : (
            <Table head={['Step', 'Credits', 'LLM calls', 'Time', 'Cost']}>
              {c.byStep.map((s) => <tr key={s.step}><Td className="font-mono text-xs">{s.step}</Td><Td>{s.credits}</Td><Td>{s.llmCalls}</Td><Td>{secs(s.ms)}</Td><Td>{usd(s.usd)}</Td></tr>)}
            </Table>
          )}
        </Panel>
        <Panel title="Cost by model" flush>
          {!c?.byModel.length ? <Empty>No model calls.</Empty> : (
            <Table head={['Model', 'Calls', 'Tokens in / out', 'Cost']}>
              {c.byModel.map((m) => <tr key={m.model}><Td className="font-mono text-xs">{m.model}</Td><Td>{m.calls}</Td><Td>{m.inTokens.toLocaleString()} / {m.outTokens.toLocaleString()}</Td><Td>{usd(m.usd)}</Td></tr>)}
            </Table>
          )}
        </Panel>
      </div>

      <Panel title="Log" note="Every web and model call in order, with timing" flush>
        {spans.length === 0 ? <Empty>No log entries.</Empty> : (
          <Table head={['Time', 'Step', 'Type', 'Detail', 'Took', 'Result']}>
            {spans.map((s, i) => (
              <tr key={i} className={s.ok === false ? 'bg-red-50/50' : ''}>
                <Td className="whitespace-nowrap font-mono text-xs">{new Date(s.at).toISOString().slice(11, 23)}</Td>
                <Td className="font-mono text-xs">{s.step}</Td>
                <Td><Badge tone={s.kind === 'llm' ? 'blue' : s.kind === 'guard' ? 'amber' : 'gray'}>{s.kind}</Badge></Td>
                <Td className="text-xs">{describe(s)}{s.error && <p className="text-red-700">{s.error}</p>}</Td>
                <Td className="tabular-nums text-xs">{s.ms != null ? secs(s.ms) : '—'}</Td>
                <Td>{s.ok === false ? <Badge tone="red">error</Badge> : s.ok ? <Badge tone="green">ok</Badge> : '—'}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </>
  );
}
