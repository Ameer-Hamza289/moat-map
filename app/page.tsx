import { APP_NAME, APP_TAGLINE, EXAMPLE_GOALS, agentMode } from '@/lib/config';
import AgentRunner from './AgentRunner';

export const dynamic = 'force-dynamic'; // read AGENT_MODE / keys at request time

export default function Page() {
  const mode = agentMode();
  return (
    <main>
      <header>
        <h1>{APP_NAME}</h1>
        <p className="muted">{APP_TAGLINE}</p>
      </header>
      <AgentRunner examples={EXAMPLE_GOALS} />
      <footer className="muted">
        {mode === 'claude' ? 'Powered by Claude + Olostep' : 'Powered by Olostep (search → extract → Answers)'}
      </footer>
    </main>
  );
}
