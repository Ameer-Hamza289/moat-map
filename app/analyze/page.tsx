import { APP_NAME, EXAMPLE_COMPANIES, EXAMPLE_COMPARISONS, EXAMPLE_STARTUPS } from '@/lib/config';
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
    <main className="mx-auto max-w-[1120px] px-5 pt-6 pb-16">
      <header className="mb-6">
        <div className="flex items-center justify-between gap-4 text-[13px] text-[#0A1F33]/55">
          <a href="/" className="rounded-sm hover:text-[#0A1F33] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]">← Home</a>
          <span className="flex items-center gap-2 font-semibold text-[#0A1F33]"><span className="size-2 rounded-full bg-[#1D9BF0]" />{APP_NAME}</span>
          {session ? (
            <form action="/api/auth/logout" method="post" className="flex items-center gap-1.5">
              <span className="max-sm:hidden">{session.email} ·</span>
              <button type="submit" className="rounded-sm hover:text-[#0A1F33] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]">Sign out</button>
            </form>
          ) : <span />}
        </div>
        <h1 className="mt-11 font-[family-name:var(--font-display)] text-4xl leading-[1.05] font-bold tracking-tight sm:text-[40px]">
          Who&apos;s eating your <em className="text-[#1D9BF0] not-italic">lunch</em>?
        </h1>
        <p className="mt-2.5 max-w-[560px] text-[#0A1F33]/55">Give it your startup&apos;s site. An LLM plans the research, Olostep reads the live web, and the LLM turns it into a cited brief.</p>
      </header>
      <ResearchApp examples={EXAMPLE_COMPANIES} compareExamples={EXAMPLE_COMPARISONS} strategyExamples={EXAMPLE_STARTUPS} writer={writer} initialStartup={startup} initialMode={mode === 'one' ? 'one' : 'strategy'} />
      <footer className="mt-10 font-[family-name:var(--font-mono)] text-xs text-[#0A1F33]/55">
        Web data by Olostep (searches, maps, scrapes, Answers, llm_extract) · writing by {llm ? providerLabel(llm.provider) : 'Olostep Answers'}
      </footer>
    </main>
  );
}
