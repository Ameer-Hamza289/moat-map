// ============================================================
//  EDIT THIS FILE FIRST at kickoff: it is the problem-specific part.
// ============================================================

export const APP_NAME = 'Olostep Research Agent';
export const APP_TAGLINE = 'An AI agent that searches, reads and extracts from the live web, with citations.';

// Example goals shown as one-click buttons in the UI (your demo flow).
export const EXAMPLE_GOALS = [
  'Research Notion as a sales prospect: what they sell, pricing tiers, recent news, and 3 talking points for outreach.',
  'Compare the pricing of the top 3 AI meeting-notes tools and recommend one for a 10-person startup.',
  'Find 5 AI-agent startups founded in Pakistan and what each one does.',
];

// Guardrails: keep a run cheap and fast.
export const MAX_STEPS = Number(process.env.AGENT_MAX_STEPS ?? 10); // model turns
export const MAX_CREDITS = Number(process.env.AGENT_MAX_CREDITS ?? 120); // stop calling Olostep past this

export const SYSTEM_PROMPT = `You are a web research agent. You have tools backed by Olostep that search, read and extract from the live web.

How to work:
1. Start with one short sentence saying your plan (which sources, which facts).
2. Use the tools. Prefer one web_search (it returns page content too) before read_url. Use list_site_urls to find a specific page on a known site. Use extract only when you need typed fields. Use quick_answer only for a single fact.
3. Every Olostep call costs credits. Do not repeat a search you already ran. Stop searching once you have enough to answer well.
4. If sources conflict, say so instead of picking one silently.

Final answer format (markdown):
- A one-line answer or recommendation first.
- Then the details, using short sections, bullets or a table.
- Cite sources inline as [n] and end with a "Sources" list of the URLs you actually used.
- Say plainly what you could not find.`;

// Which engine runs a goal: 'claude' (tool-use agent) or 'olostep' (search -> extract -> Answers, no LLM key).
// AGENT_MODE=claude|olostep forces one; otherwise Olostep-only is used when no real Anthropic key is set.
export function agentMode(): 'claude' | 'olostep' {
  const forced = process.env.AGENT_MODE;
  if (forced === 'claude' || forced === 'olostep') return forced;
  const k = process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  const looksReal = k.startsWith('sk-ant-') && k.length > 40 && !k.includes('...');
  return looksReal ? 'claude' : 'olostep';
}
