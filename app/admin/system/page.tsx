import { APP_NAME, MAX_CREDITS, MAX_STEPS } from '@/lib/config';
import { db } from '@/lib/db';
import { getLLM, providerLabel } from '@/lib/llm';
import { LIMITS } from '@/lib/limits';
import { MOCK } from '@/lib/olostep';
import { Badge, PageHeader, Panel, Table, Td } from '../ui';

export const dynamic = 'force-dynamic';

const COLLECTIONS: [string, string][] = [
  ['chats', 'Saved conversations'], ['users', 'Per-user settings, Notion links, suspensions'], ['feedback', 'User feedback'],
  ['runs', 'Agent run traces (30-day expiry)'], ['checkpoints', 'Resumable run state (30-day expiry)'], ['snapshots', 'Competitor site snapshots'],
  ['limits', 'Rate limits, quotas, locks (self-expiring)'], ['admin_audit', 'Admin audit log'],
];

async function dbInfo() {
  const started = Date.now();
  try {
    const d = await db();
    await d.command({ ping: 1 });
    const ping = Date.now() - started;
    const [stats, counts] = await Promise.all([
      d.stats() as Promise<{ dataSize?: number; storageSize?: number; db?: string }>,
      Promise.all(COLLECTIONS.map(([n]) => d.collection(n).estimatedDocumentCount().catch(() => 0))),
    ]);
    return { ok: true as const, ping, name: stats.db ?? d.databaseName, size: stats.dataSize ?? 0, storage: stats.storageSize ?? 0, counts };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

const mb = (b: number) => `${(b / 1024 / 1024).toFixed(2)} MB`;

export default async function SystemPage() {
  const info = await dbInfo();
  const env = (k: string) => !!process.env[k];
  const main = getLLM('main');
  const worker = getLLM('worker');
  const checks: [string, boolean, string][] = [
    ['Database', info.ok, info.ok ? `Connected · ${info.ping}ms ping` : info.error],
    ['Olostep (web research)', env('OLOSTEP_API_KEY') || MOCK, MOCK ? 'Mock mode: fake data, no credits spent' : env('OLOSTEP_API_KEY') ? 'API key set' : 'OLOSTEP_API_KEY missing'],
    ['Language model', !!main, main ? `${providerLabel(main.provider)} · ${main.model}` : 'No LLM key: falls back to Olostep extraction'],
    ['Google sign-in', env('GOOGLE_CLIENT_ID') && env('GOOGLE_CLIENT_SECRET'), 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET'],
    ['Session signing', env('AUTH_SECRET'), 'AUTH_SECRET'],
    ['Sign-in allow-list', true, env('AUTH_ALLOWED_EMAILS') ? 'Only listed emails can sign in' : 'Open: any verified Google account'],
    ['Notion export', env('NOTION_CLIENT_ID'), env('NOTION_CLIENT_ID') ? 'Configured' : 'NOTION_CLIENT_ID not set'],
    ['Admin account', env('ADMIN_EMAIL') && env('ADMIN_PASSWORD'), process.env.ADMIN_EMAIL ?? 'ADMIN_EMAIL not set'],
  ];

  return (
    <>
      <PageHeader title="System" sub="Service health, configuration and storage. Secrets are never shown, only whether they are set." />
      <Panel title="Health" flush>
        <Table head={['Service', 'Status', 'Detail']}>
          {checks.map(([name, ok, detail]) => (
            <tr key={name}><Td className="font-medium">{name}</Td><Td>{ok ? <Badge tone="green">OK</Badge> : <Badge tone="amber">Needs setup</Badge>}</Td><Td className="text-[#0A1F33]/70">{detail}</Td></tr>
          ))}
        </Table>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Limits & guardrails" note="Set with env vars, then restart" flush>
          <Table head={['Setting', 'Value', 'Env var']}>
            {([
              ['Requests per user per minute', LIMITS.perMinute, 'LIMIT_REQUESTS_PER_MINUTE'],
              ['Credits per user per day', LIMITS.userDailyCredits, 'LIMIT_USER_DAILY_CREDITS'],
              ['Credits for the app per day', LIMITS.globalDailyCredits, 'LIMIT_GLOBAL_DAILY_CREDITS'],
              ['Credits needed to start a run', LIMITS.minCreditsToStart, 'LIMIT_MIN_CREDITS_TO_START'],
              ['Run lock timeout', `${LIMITS.lockSeconds}s`, 'LIMIT_LOCK_SECONDS'],
              ['Max request body', `${LIMITS.maxBodyBytes / 1000} KB`, '—'],
              ['Agent max steps', MAX_STEPS, 'AGENT_MAX_STEPS'],
              ['Agent credit cap per run', MAX_CREDITS, 'AGENT_MAX_CREDITS'],
            ] as const).map(([k, v, e]) => <tr key={k}><Td className="min-w-52">{k}</Td><Td className="font-medium tabular-nums">{v}</Td><Td className="font-mono text-xs text-[#0A1F33]/60">{e}</Td></tr>)}
          </Table>
        </Panel>
        <Panel title="Storage" note={info.ok ? `${info.name} · ${mb(info.size)} data · ${mb(info.storage)} on disk` : 'Unavailable'} flush>
          <Table head={['Collection', 'Documents', 'Holds']}>
            {COLLECTIONS.map(([n, what], i) => <tr key={n}><Td className="font-mono text-xs">{n}</Td><Td className="tabular-nums">{info.ok ? info.counts[i].toLocaleString() : '—'}</Td><Td className="text-[#0A1F33]/70">{what}</Td></tr>)}
          </Table>
        </Panel>
      </div>

      <Panel title="Runtime">
        <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
          {([
            ['App', APP_NAME], ['Environment', process.env.NODE_ENV ?? '—'], ['Node.js', process.version],
            ['Worker model', worker ? `${providerLabel(worker.provider)} · ${worker.model}` : '—'],
          ] as const).map(([k, v]) => <div key={k}><dt className="text-xs text-[#0A1F33]/55">{k}</dt><dd className="mt-0.5 font-medium">{v}</dd></div>)}
        </dl>
      </Panel>
    </>
  );
}
