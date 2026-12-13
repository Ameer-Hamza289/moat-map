// ============================================================
//  EDIT THIS FILE FIRST at kickoff: it is the problem-specific part.
// ============================================================

export const APP_NAME = 'MoatMap';
export const APP_TAGLINE = 'Competitive research in minutes. Enter your website or describe your business: MoatMap finds your closest competitors, analyzes what their customers complain about, and delivers a cited brief with market gaps, ranked opportunities and an implementation plan.';

// One-click demo startups for the strategy agent.
export const EXAMPLE_STARTUPS = ['cal.com', 'posthog.com', 'plausible.io'];

// One-click demo companies (name or URL).
export const EXAMPLE_COMPANIES = ['Linear', 'https://posthog.com', 'Cal.com'];
export const EXAMPLE_COMPARISONS: [string, string][] = [['Linear', 'https://posthog.com']];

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
- Say plainly what you could not find.
- Never mention the tools, services or vendors you used (for example the search or scraping provider or the model) in your answer.`;

// Company research: Olostep gathering + writer step share this credit cap (~45 gather + ~20 write by default).
export const COMPANY_MAX_CREDITS = Number(process.env.COMPANY_MAX_CREDITS ?? 100);

export const COMPANY_SYSTEM_PROMPT = `You are a B2B sales research agent. You turn web sources about one company into a cited prospect report.
You have Olostep tools (web_search, read_url, list_site_urls, extract, quick_answer). Sources are already gathered for you. If a section would otherwise say "Not found" (leadership names are the usual gap), make ONE targeted call first, e.g. quick_answer "Who are the founders and CEO of <company>?", then write the report. At most two tool calls in total.

Write the final report in markdown with exactly these sections:
# <Company name>
**One-line summary** of what they do and for whom.
## What they do
## Products
## Pricing  (plan names, prices, billing basis; say "not public" if so)
## Team and leadership  (founders and executives with titles; headcount if known)
## Recent news  (dated bullets, newest first)
## Hiring signals  (from the SIGNALS source: open roles, teams hiring, locations, and one line on what it suggests about their priorities; "Not found." if there is no SIGNALS source)
## Outreach angles  (3 bullets: a specific hook from the research and why it matters to them)
## Sources  (numbered list: n. URL)

Rules: cite every fact inline as [n] (plain ASCII square brackets) using the source numbers, on every bullet and every paragraph (a critic removes uncited bullets). Never invent facts, names or numbers. If a section has no support in the sources, write "Not found." Keep it tight: about 350-500 words before Sources. Never mention the tools, services or vendors you used (for example the search or scraping provider or the model) in your answer.`;

// Which engine runs: 'llm' (Groq / Claude agent) or 'olostep' (Olostep-only, no LLM key).
// LLM_PROVIDER=groq|claude|openai|none (or AGENT_MODE=olostep) forces it; see lib/llm.ts.
export { providerName, providerLabel } from './llm';
