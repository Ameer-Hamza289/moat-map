import { APP_NAME, APP_TAGLINE, EXAMPLE_COMPANIES, EXAMPLE_COMPARISONS, EXAMPLE_STARTUPS } from '@/lib/config';
import { getLLM, providerLabel } from '@/lib/llm';
import { getSession } from '@/lib/auth';
import ResearchApp from '../ResearchApp';

export const dynamic = 'force-dynamic'; // read LLM_PROVIDER / keys at request time

export default async function Page({ searchParams }: { searchParams: Promise<{ startup?: string; mode?: string }> }) {
  const { startup, mode } = await searchParams;
  const session = await getSession();
  const llm = getLLM();
  const writer = llm ? `${providerLabel(llm.provider)} (${llm.model})` : 'Olostep Answers (no LLM key)';
  return (
    <main className="mx-auto max-w-6xl px-5 pt-10 pb-16">
      <header className="mb-8 space-y-1">
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <a href="/" className="hover:text-foreground">← Home</a>
          {session && (
            <form action="/api/auth/logout" method="post" className="flex items-center gap-3">
              <span>{session.email}</span>
              <button type="submit" className="rounded-md px-2 py-1 hover:bg-muted hover:text-foreground">Sign out</button>
            </form>
          )}
        </div>
        <h1 className="text-3xl font-semibold tracking-tight">{APP_NAME}</h1>
        <p className="text-muted-foreground">{APP_TAGLINE}</p>
      </header>
      <ResearchApp examples={EXAMPLE_COMPANIES} compareExamples={EXAMPLE_COMPARISONS} strategyExamples={EXAMPLE_STARTUPS} writer={writer} initialStartup={startup} initialMode={mode === 'one' ? 'one' : 'strategy'} />
      <footer className="mt-10 text-sm text-muted-foreground">
        Web data by Olostep (searches, maps, scrapes, Answers, llm_extract) · writing by {llm ? providerLabel(llm.provider) : 'Olostep Answers'}
      </footer>
    </main>
  );
}
