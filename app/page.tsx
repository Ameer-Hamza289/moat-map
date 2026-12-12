import { APP_NAME, APP_TAGLINE, EXAMPLE_COMPANIES, EXAMPLE_COMPARISONS, EXAMPLE_STARTUPS } from '@/lib/config';
import { getLLM, providerLabel } from '@/lib/llm';
import ResearchApp from './ResearchApp';

export const dynamic = 'force-dynamic'; // read LLM_PROVIDER / keys at request time

export default function Page() {
  const llm = getLLM();
  const writer = llm ? `${providerLabel(llm.provider)} (${llm.model})` : 'Olostep Answers (no LLM key)';
  return (
    <main>
      <header>
        <h1>{APP_NAME}</h1>
        <p className="muted">{APP_TAGLINE}</p>
      </header>
      <ResearchApp examples={EXAMPLE_COMPANIES} compareExamples={EXAMPLE_COMPARISONS} strategyExamples={EXAMPLE_STARTUPS} writer={writer} />
      <footer className="muted">
        Web data by Olostep (searches, maps, scrapes, Answers, llm_extract) · writing by {llm ? providerLabel(llm.provider) : 'Olostep Answers'}
      </footer>
    </main>
  );
}
