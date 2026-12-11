import { APP_NAME, APP_TAGLINE, EXAMPLE_GOALS } from '@/lib/config';
import AgentRunner from './AgentRunner';

export default function Page() {
  return (
    <main>
      <header>
        <h1>{APP_NAME}</h1>
        <p className="muted">{APP_TAGLINE}</p>
      </header>
      <AgentRunner examples={EXAMPLE_GOALS} />
      <footer className="muted">Powered by Claude + Olostep</footer>
    </main>
  );
}
