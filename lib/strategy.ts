// Startup Strategy Agent: give it YOUR startup's URL and it works on its own.
//   1. Reads your site (Olostep map + scrapes) and profiles your product.
//   2. Finds your competitors (Olostep Answers, web-grounded).
//   3. Researches each competitor in parallel (map, pricing/product pages, launch news).
//   4. Mines customer complaints about you and them (Olostep search over Reddit, G2, Capterra, HN...).
//   5. Writes a cited gap report with ranked enhancement ideas.
//   6. Drafts an implementation plan for the top ideas: phases, bottlenecks and how to solve them.
//   7. Diffs against the last run for the same startup and lists what changed.
// LLM steps run on the configured provider (Groq by default); small extraction steps use worker models.
// With no LLM key, Olostep llm_extract and Answers do the thinking instead.
import { promises as fs } from 'fs';
import path from 'path';
import type { AgentEvent } from './agent';
import { getLLM, parseJsonObject, providerLabel, type LLM } from './llm';
import { searchWeb, mapSite, readUrl, extractFromUrl, olo, parseJsonContent, CREDITS, MOCK, type SearchHit } from './olostep';
import { normalizeUrl, nameFromHost, looksLikeUrl, tidy, clip, pickPages, NOT_OFFICIAL } from './company';
import { normalizeCitations } from './critic';

const N_COMPETITORS = Number(process.env.STRATEGY_COMPETITORS ?? 3);
const MAX_CREDITS = Number(process.env.STRATEGY_MAX_CREDITS ?? 250);
const N_PLANS = Number(process.env.STRATEGY_PLANS ?? 3);
const SNAPSHOT_DIR = process.env.STRATEGY_DATA_DIR ?? path.join(process.cwd(), '.data', 'strategy');
const VOICE_DOMAINS = ['reddit.com', 'news.ycombinator.com', 'g2.com', 'capterra.com', 'trustpilot.com', 'producthunt.com'];
const YEAR = new Date().getFullYear();

type Src = { n: number; url: string; title: string };
export type Profile = { name: string; one_liner: string; category: string; audience: string; key_features: string[]; pricing: string; differentiators: string[]; sources: number[] };
export type Competitor = { name: string; website: string; why?: string };
export type CompetitorIntel = Competitor & { positioning: string; key_features: string[]; pricing: string; recent_launches: { what: string; when?: string; source?: number }[]; strengths: string[]; weaknesses: string[]; sources: number[] };
export type Complaint = { about: string; theme: string; detail: string; source: number };
export type Idea = { title: string; description: string; rationale: string; evidence: number[]; impact: number; effort: number; confidence: number; score: number };
export type Plan = {
  idea: string;
  goal: string;
  phases: { name: string; duration: string; steps: string[] }[];
  bottlenecks: { bottleneck: string; solution: string }[];
  success_metrics: string[];
  first_week: string[];
};
export type Analysis = {
  summary: string;
  feature_gaps: { gap: string; who_has_it: string[]; evidence: number[] }[];
  switching_opportunities: { from: string; pain: string; pitch: string; evidence: number[] }[];
  pricing_opportunities: { insight: string; evidence: number[] }[];
  ideas: Idea[];
};
export type Snapshot = {
  at: string;
  website: string;
  competitors: { name: string; website: string; pricing: string; launches: string[]; launch_urls?: string[] }[];
  complaint_themes: string[];
  ideas: string[];
};
export type StrategyFinal = Extract<AgentEvent, { type: 'final' }> & { strategy: { profile: Profile; competitors: CompetitorIntel[]; analysis: Analysis; plans: Plan[]; changes: string[] } };

// ---------- Orchestrator ----------

export async function* runStrategy(input: string): AsyncGenerator<AgentEvent | StrategyFinal> {
  const llm = getLLM('main');
  const writer = llm ? `${providerLabel(llm.provider)} (${llm.model})` : 'Olostep llm_extract + Answers';
  let credits = 0;
  let steps = 0;
  const sources: Src[] = [];
  const addSource = (url: string, title: string) => {
    const f = sources.find((s) => s.url === url);
    if (f) return f.n;
    sources.push({ n: sources.length + 1, url, title });
    return sources.length;
  };
  const canSpend = (n: number) => credits + n <= MAX_CREDITS;

  yield { type: 'text', text: `Plan: read your site, find ${N_COMPETITORS} competitors, research them and what customers complain about, then write a gap report and implementation plans. Web data: Olostep. Reasoning: ${writer}.` };

  // ---- 1. Your startup ----
  steps++;
  let website: string;
  if (looksLikeUrl(input)) website = normalizeUrl(input);
  else {
    yield { type: 'tool_call', id: 'own_resolve', name: 'find_website', input: { query: `${input} official website` } };
    const r = await searchWeb(`${input} official website`, { limit: 6, scrape: false });
    credits += r.credits;
    const hit = r.hits.find((h) => h.url && !NOT_OFFICIAL.test(new URL(h.url).hostname));
    if (!hit) {
      yield { type: 'tool_result', id: 'own_resolve', name: 'find_website', summary: 'No website found', credits: r.credits, ok: false };
      yield { type: 'error', message: `Could not find a website for "${input}". Paste your URL instead.` };
      return;
    }
    website = normalizeUrl(hit.url);
    yield { type: 'tool_result', id: 'own_resolve', name: 'find_website', summary: website, credits: r.credits, ok: true };
  }
  const host = new URL(website).hostname.replace(/^www\./, '');

  yield { type: 'tool_call', id: 'own_map', name: 'list_site_urls', input: { url: website } };
  let ownPages: { key: string; url: string }[] = [{ key: 'home', url: website }];
  try {
    const m = await mapSite(website, 'pricing plans features product about customers', 80);
    credits += m.credits;
    ownPages = [...ownPages, ...pickPages(website, m.urls, ['pricing', 'product', 'about'])];
    yield { type: 'tool_result', id: 'own_map', name: 'list_site_urls', summary: `Mapped ${m.urls.length} URLs; reading ${ownPages.map((p) => p.key).join(', ')}`, credits: m.credits, ok: true };
  } catch (e: any) {
    yield { type: 'tool_result', id: 'own_map', name: 'list_site_urls', summary: `Error: ${e?.message ?? e}`, credits: 0, ok: false };
  }
  for (const p of ownPages) yield { type: 'tool_call', id: `own_${p.key}`, name: 'read_url', input: { url: p.url } };
  const ownReads = await Promise.all(ownPages.map((p) => readUrl(p.url).then((r) => ({ p, md: tidy(r.markdown), cost: r.credits, err: '' })).catch((e: any) => ({ p, md: '', cost: 0, err: String(e?.message ?? e) }))));
  const ownDocs: { n: number; key: string; md: string }[] = [];
  for (const r of ownReads) {
    credits += r.cost;
    if (r.md) ownDocs.push({ n: addSource(r.p.url, `Your ${r.p.key} page`), key: r.p.key, md: r.md });
    yield { type: 'tool_result', id: `own_${r.p.key}`, name: 'read_url', summary: r.md ? `Read your ${r.p.key} page` : `Error: ${r.err}`, credits: r.cost, ok: !!r.md };
  }
  if (!ownDocs.length) { yield { type: 'error', message: `Could not read ${website}.` }; return; }

  yield { type: 'tool_call', id: 'profile', name: 'profile_product', input: { url: website } };
  const profile = await profileProduct(llm, website, ownDocs);
  credits += profile.cost;
  yield { type: 'tool_result', id: 'profile', name: 'profile_product', summary: `${profile.p.name}: ${profile.p.one_liner}`.slice(0, 160), credits: profile.cost, ok: true };
  const me = profile.p;

  // ---- 2. Competitors ----
  // A re-run tracks the same competitors as last time, so the diff shows real changes, not a different list.
  steps++;
  const prev = await loadSnapshot(host);
  yield { type: 'tool_call', id: 'discover', name: 'find_competitors', input: { query: prev ? `tracking the competitors from ${prev.at.slice(0, 10)}` : `closest competitors of ${me.name} (${me.category})` } };
  const disc = prev?.competitors.length
    ? { list: prev.competitors.map((c) => ({ name: c.name, website: c.website })), sources: [] as string[], cost: 0 }
    : await discoverCompetitors(me, website, host, N_COMPETITORS);
  credits += disc.cost;
  disc.sources.forEach((u) => addSource(u, 'Competitor discovery (Olostep Answers)'));
  const competitors = disc.list;
  yield { type: 'tool_result', id: 'discover', name: 'find_competitors', summary: competitors.length ? competitors.map((c) => c.name).join(', ') : 'No competitors found', credits: disc.cost, ok: competitors.length > 0 };
  if (!competitors.length) { yield { type: 'error', message: 'Could not identify competitors. Try again or check the URL.' }; return; }

  // ---- 3. Research each competitor (Olostep in parallel) ----
  steps++;
  for (const c of competitors) yield { type: 'tool_call', id: `comp_${c.name}`, name: 'research_competitor', input: { url: c.website } };
  const gathered = await Promise.all(competitors.map((c) => gatherCompetitor(c, canSpend)));
  const intel: CompetitorIntel[] = [];
  // Extraction runs on worker models, two at a time (each Groq model has its own per-minute budget).
  const extracted = await Promise.all(
    gathered.map(async (g, i) => {
      const docs = g.docs.map((d) => ({ ...d, n: addSource(d.url, `${g.c.name} ${d.key}`) }));
      const news = g.news.map((h) => ({ ...h, n: addSource(h.url, h.title ?? `${g.c.name} news`) }));
      await stagger(i);
      return { g, r: await extractCompetitor(llm ? getLLM('worker', i) : null, g.c, docs, news) };
    }),
  );
  for (const { g, r } of extracted) {
    credits += g.cost + r.cost;
    intel.push(r.intel);
    yield {
      type: 'tool_result', id: `comp_${g.c.name}`, name: 'research_competitor',
      summary: `${g.docs.length} pages, ${g.news.length} news · ${r.intel.pricing ? `pricing: ${r.intel.pricing.slice(0, 60)}` : 'pricing not found'}`,
      credits: g.cost + r.cost, ok: g.docs.length > 0,
    };
  }

  // ---- 4. Voice of the customer ----
  steps++;
  yield { type: 'tool_call', id: 'voice', name: 'mine_complaints', input: { query: `complaints about ${[me.name, ...competitors.map((c) => c.name)].join(', ')}` } };
  const voice = await mineComplaints(llm ? getLLM('worker', 0) : null, me, competitors, addSource, canSpend);
  credits += voice.cost;
  yield { type: 'tool_result', id: 'voice', name: 'mine_complaints', summary: `${voice.complaints.length} complaints from ${voice.threads} threads and reviews`, credits: voice.cost, ok: true };

  // ---- 5. Gap analysis + ranked ideas ----
  steps++;
  yield { type: 'tool_call', id: 'gaps', name: 'gap_analysis', input: { check: `${me.name} vs ${competitors.length} competitors` } };
  const gap = await analyzeGaps(llm, me, intel, voice.complaints, sources.length);
  credits += gap.cost;
  const valid = new Set(sources.map((s) => s.n));
  const cleaned = critiqueAnalysis(gap.a, valid);
  yield { type: 'tool_result', id: 'gaps', name: 'gap_analysis', summary: `${cleaned.a.ideas.length} ideas, ${cleaned.a.feature_gaps.length} feature gaps · critic: ${cleaned.note}`, credits: gap.cost, ok: true };

  // ---- 6. Implementation plans for the top ideas ----
  steps++;
  const top = cleaned.a.ideas.slice(0, N_PLANS);
  yield { type: 'tool_call', id: 'plans', name: 'plan_implementation', input: { check: top.map((i) => i.title).join(' · ') } };
  const plans = await planIdeas(llm, me, top, cleaned.a);
  credits += plans.cost;
  yield { type: 'tool_result', id: 'plans', name: 'plan_implementation', summary: `${plans.plans.length} plans with ${plans.plans.reduce((n, p) => n + p.bottlenecks.length, 0)} bottlenecks and fixes`, credits: plans.cost, ok: plans.plans.length > 0 };

  // ---- 7. Diff against the last run ----
  const snap: Snapshot = {
    at: new Date().toISOString(),
    website,
    competitors: intel.map((c) => ({
      name: c.name, website: c.website, pricing: c.pricing,
      launches: c.recent_launches.map((l) => l.what),
      launch_urls: c.recent_launches.map((l) => sources.find((s) => s.n === l.source)?.url ?? '').filter(Boolean),
    })),
    complaint_themes: [...new Set(voice.complaints.map((c) => `${c.about}: ${c.theme}`))],
    ideas: cleaned.a.ideas.map((i) => i.title),
  };
  const changes = prev ? diffSnapshots(prev, snap) : [];
  await saveSnapshot(host, snap).catch(() => {});

  const text = renderReport({ me, website, intel, complaints: voice.complaints, analysis: cleaned.a, plans: plans.plans, changes, prev, sources, writer });
  yield {
    type: 'final', text, sources: sources.map((s) => s.url), credits, steps,
    strategy: { profile: me, competitors: intel, analysis: cleaned.a, plans: plans.plans, changes },
  };
}

// ---------- 1. Profile ----------

async function profileProduct(llm: LLM | null, website: string, docs: { n: number; key: string; md: string }[]): Promise<{ p: Profile; cost: number }> {
  const fallbackName = nameFromHost(website);
  const empty: Profile = { name: fallbackName, one_liner: '', category: '', audience: '', key_features: [], pricing: '', differentiators: [], sources: docs.map((d) => d.n) };
  const worker = getLLM('worker', 0);
  if (llm && worker) {
    const budget = Math.floor(worker.contextChars * 0.8);
    const per = Math.floor(budget / docs.length);
    const j = await askJson(worker, `You profile a software product from its own website. Return JSON:
{"name": string, "one_liner": string, "category": string (e.g. "product analytics", "scheduling software"), "audience": string, "key_features": string[] (max 10), "pricing": string (plans and prices, or "not public"), "differentiators": string[] (max 5)}
Use only the pages given.`, docs.map((d) => `[${d.n}] ${d.key.toUpperCase()} PAGE\n${clip(d.md, per)}`).join('\n\n---\n\n'));
    return { p: { ...empty, ...pickProfile(j), sources: docs.map((d) => d.n) }, cost: 0 };
  }
  if (MOCK) return { p: { ...empty, one_liner: 'Mock product', category: 'software' }, cost: 0 };
  const r = await extractFromUrl(docs[0] ? website : website, {
    type: 'object',
    properties: {
      name: { type: 'string' }, one_liner: { type: 'string' }, category: { type: 'string' }, audience: { type: 'string' },
      key_features: { type: 'array', items: { type: 'string' } }, pricing: { type: 'string' }, differentiators: { type: 'array', items: { type: 'string' } },
    },
  }, 'Profile this product: what it is, its category, who it is for, key features, pricing and differentiators.');
  return { p: { ...empty, ...pickProfile(r.data) }, cost: r.credits };
}

function pickProfile(j: any): Partial<Profile> {
  if (!j || typeof j !== 'object') return {};
  const arr = (v: any) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  return {
    ...(j.name ? { name: String(j.name) } : {}),
    one_liner: String(j.one_liner ?? ''), category: String(j.category ?? ''), audience: String(j.audience ?? ''),
    key_features: arr(j.key_features).slice(0, 10), pricing: String(j.pricing ?? ''), differentiators: arr(j.differentiators).slice(0, 5),
  };
}

// ---------- 2. Competitor discovery ----------

async function discoverCompetitors(me: Profile, website: string, host: string, n: number): Promise<{ list: Competitor[]; sources: string[]; cost: number }> {
  if (MOCK) return { list: [{ name: 'Mock Rival', website: 'https://example.com' }], sources: [], cost: 0 };
  let cost = 0;
  const list: Competitor[] = [];
  const sources: string[] = [];
  const push = (name: string, site: string, why?: string) => {
    try {
      const w = normalizeUrl(site);
      const h = new URL(w).hostname.replace(/^www\./, '');
      if (h === host || NOT_OFFICIAL.test(h) || list.some((c) => c.website === w || c.name.toLowerCase() === name.toLowerCase())) return;
      list.push({ name: name.trim(), website: w, why });
    } catch {}
  };

  // Olostep Answers: web-grounded list with sources.
  try {
    const task = `Who are the ${n + 2} closest direct competitors of ${me.name} (${website}), a ${me.category || 'software product'} for ${me.audience || 'businesses'}? Only real companies that sell a similar product, each with its official website domain.`;
    const r = await olo<any>('/answers', { task, json_format: { competitors: 'Name (domain.com) - one-line reason; Name (domain.com) - one-line reason' } });
    cost += CREDITS.answer;
    const j = parseJsonContent(r?.result?.json_content) as any;
    const raw = typeof j === 'string' ? j : Array.isArray(j?.competitors) ? j.competitors.map((c: any) => (typeof c === 'string' ? c : `${c.name} (${c.website ?? c.domain}) - ${c.reason ?? ''}`)).join('; ') : String(j?.competitors ?? '');
    for (const m of raw.matchAll(/([^;()\n]+?)\s*\(\s*((?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}[^)\s]*)\s*\)\s*(?:[-–:]\s*([^;\n]*))?/gi)) push(m[1].replace(/^[\s,.\d-]+/, ''), m[2], m[3]?.trim());
    ((r?.result?.sources ?? []) as any[]).map((s) => (typeof s === 'string' ? s : s?.url)).filter(Boolean).slice(0, 4).forEach((u: string) => sources.push(u));
  } catch {}

  // Fallback: an "alternatives" search, keeping vendor sites (not listicles) from the results.
  if (list.length < 2) {
    try {
      const r = await searchWeb(`${me.name} alternatives competitors`, { limit: 10, scrape: false });
      cost += r.credits;
      for (const h of r.hits) if (h.url && !/alternative|vs|best|top|compare|review/i.test(h.url)) push(nameFromHost(h.url), h.url);
    } catch {}
  }
  return { list: list.slice(0, n), sources, cost };
}

// ---------- 3. Competitor research ----------

type CompDoc = { key: string; url: string; md: string };

async function gatherCompetitor(c: Competitor, canSpend: (n: number) => boolean) {
  let cost = 0;
  const docs: CompDoc[] = [];
  let news: SearchHit[] = [];
  let pages: { key: string; url: string }[] = [{ key: 'home', url: c.website }];
  try {
    const m = await mapSite(c.website, 'pricing plans features product', 60);
    cost += m.credits;
    pages = [...pages, ...pickPages(c.website, m.urls, ['pricing', 'product'])];
  } catch {}
  const host = new URL(c.website).hostname.replace(/^www\./, '');
  const [reads, n] = await Promise.all([
    Promise.all(pages.map((p) => readUrl(p.url).then((r) => ({ p, md: tidy(r.markdown), cost: r.credits })).catch(() => ({ p, md: '', cost: 0 })))),
    canSpend(40)
      ? searchWeb(`${c.name} ${host} launches announces new feature ${YEAR}`, { limit: 4, scrape: false }).catch(() => ({ hits: [] as SearchHit[], credits: 0 }))
      : Promise.resolve({ hits: [] as SearchHit[], credits: 0 }),
  ]);
  for (const r of reads) { cost += r.cost; if (r.md) docs.push({ key: r.p.key, url: r.p.url, md: r.md }); }
  cost += n.credits;
  news = n.hits.filter((h) => h.url);
  return { c, docs, news, cost };
}

async function extractCompetitor(worker: LLM | null, c: Competitor, docs: (CompDoc & { n: number })[], news: (SearchHit & { n: number })[]): Promise<{ intel: CompetitorIntel; cost: number }> {
  const base: CompetitorIntel = { ...c, positioning: '', key_features: [], pricing: '', recent_launches: [], strengths: [], weaknesses: [], sources: [...docs.map((d) => d.n), ...news.map((h) => h.n)] };
  if (worker) {
    const budget = Math.floor(worker.contextChars * 0.8);
    const per = Math.floor((budget * 0.8) / Math.max(docs.length, 1));
    const body = [
      ...docs.map((d) => `[${d.n}] ${c.name} ${d.key.toUpperCase()} PAGE\n${clip(d.md, per)}`),
      ...news.map((h) => `[${h.n}] NEWS: ${h.title ?? ''} — ${clip(h.description, 300)}`),
    ].join('\n\n---\n\n');
    const j = await askJson(worker, `You analyze a competitor from its website and news. Return JSON:
{"positioning": string (one sentence), "key_features": string[] (max 8), "pricing": string (plan names and prices, or "not public"),
 "recent_launches": [{"what": string, "when": string, "source": number}] (max 4, from NEWS or site, source = the [n] it came from),
 "strengths": string[] (max 3), "weaknesses": string[] (max 3, only if the sources suggest them)}
Use only the sources given.`, body);
    if (j) {
      const arr = (v: any) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
      return {
        intel: {
          ...base,
          positioning: String(j.positioning ?? ''), key_features: arr(j.key_features).slice(0, 8), pricing: String(j.pricing ?? ''),
          recent_launches: (Array.isArray(j.recent_launches) ? j.recent_launches : []).slice(0, 4).map((l: any) => ({ what: String(l?.what ?? ''), when: l?.when ? String(l.when) : undefined, source: Number(l?.source) || undefined })).filter((l: any) => l.what),
          strengths: arr(j.strengths).slice(0, 3), weaknesses: arr(j.weaknesses).slice(0, 3),
        },
        cost: 0,
      };
    }
    return { intel: base, cost: 0 };
  }
  // Olostep-only: llm_extract on the competitor's home page.
  if (MOCK) return { intel: { ...base, positioning: 'mock', pricing: 'mock' }, cost: 0 };
  try {
    const r = await extractFromUrl(c.website, {
      type: 'object',
      properties: { positioning: { type: 'string' }, key_features: { type: 'array', items: { type: 'string' } }, pricing: { type: 'string' } },
    }, `Summarize ${c.name}: one-sentence positioning, key features, and pricing if shown.`);
    const d = (r.data ?? {}) as any;
    return {
      intel: { ...base, positioning: String(d.positioning ?? ''), key_features: Array.isArray(d.key_features) ? d.key_features.map(String).slice(0, 8) : [], pricing: String(d.pricing ?? ''), recent_launches: news.slice(0, 3).map((h) => ({ what: h.title ?? h.url, source: h.n })) },
      cost: r.credits,
    };
  } catch {
    return { intel: base, cost: 0 };
  }
}

// ---------- 4. Complaints ----------

async function mineComplaints(worker: LLM | null, me: Profile, comps: Competitor[], addSource: (u: string, t: string) => number, canSpend: (n: number) => boolean) {
  let cost = 0;
  const queries = [
    `${me.name} ${me.category} complaints problems review`,
    `${comps.map((c) => c.name).join(' OR ')} complaints problems switching away`,
  ];
  const hits: (SearchHit & { n: number })[] = [];
  for (const q of queries) {
    if (!canSpend(25)) break;
    try {
      let r = await searchWeb(q, { limit: 5, scrape: true, includeDomains: VOICE_DOMAINS });
      cost += r.credits;
      if (r.hits.length < 2 && canSpend(25)) { r = await searchWeb(`${q} reddit`, { limit: 5, scrape: true }); cost += r.credits; }
      for (const h of r.hits) if (h.url && !hits.some((x) => x.url === h.url)) hits.push({ ...h, n: addSource(h.url, h.title ?? 'Customer discussion') });
    } catch {}
  }
  if (!hits.length) return { complaints: [] as Complaint[], threads: 0, cost };
  const names = [me.name, ...comps.map((c) => c.name)];

  if (worker) {
    // Some review sites block scraping and come back empty: send only pages with text.
    const readable = hits.filter((h) => (h.content ?? '').length > 200 || (h.description ?? '').length > 80);
    const per = Math.floor((worker.contextChars * 0.85) / Math.max(readable.length, 1));
    const body = readable.map((h) => `[${h.n}] ${h.title ?? ''} (${h.url})\n${clip(tidy(h.content || h.description || ''), per)}`).join('\n\n---\n\n');
    const prompt = `You extract real customer complaints from forum threads and reviews. Companies of interest: ${names.join(', ')}.
Return JSON: {"complaints": [{"about": one of ${JSON.stringify(names)}, "theme": short label (e.g. "pricing", "slow support", "missing integrations"), "detail": one sentence in the customer's terms, "source": the [n] it came from}]}
Up to 12; aim for at least one per source that mentions any downside. Only complaints actually stated in the sources, not guesses. Reviews often list "cons", "dislikes" or low-star reasons: those count.`;
    const parse = (j: any): Complaint[] =>
      (Array.isArray(j?.complaints) ? j.complaints : Array.isArray(j) ? j : [])
        .map((c: any) => ({ about: String(c?.about ?? ''), theme: String(c?.theme ?? ''), detail: String(c?.detail ?? ''), source: Number(String(c?.source ?? '').match(/\d+/)?.[0]) }))
        .filter((c: Complaint) => c.detail && hits.some((h) => h.n === c.source));
    const first = await askJson(worker, prompt, body).catch((e: any) => ({ error: String(e?.message ?? e) }));
    let list = parse(first);
    await debugDump('voice', { model: worker.model, hits: hits.map((h) => ({ n: h.n, url: h.url, chars: (h.content ?? '').length })), first });
    // One model sometimes returns nothing usable: try the other worker once.
    if (list.length < 2) {
      const more = parse(await askJson(getLLM('worker', 1) ?? worker, prompt, body).catch(() => null));
      list = [...list, ...more.filter((m) => !list.some((x) => x.detail === m.detail))];
    }
    return { complaints: list.slice(0, 12), threads: hits.length, cost };
  }
  // Olostep-only: list the threads as evidence; Answers summarizes themes later in the gap step.
  return { complaints: hits.map((h) => ({ about: names.find((n) => (h.title ?? '').toLowerCase().includes(n.toLowerCase())) ?? names[0], theme: 'discussion', detail: h.title ?? h.url, source: h.n })), threads: hits.length, cost };
}

// ---------- 5. Gap analysis ----------

const GAP_SYSTEM = `You are a product strategy analyst for a startup. Using ONLY the research JSON given (numbers in "src"/"source" are citation ids), return JSON:
{"summary": 2-3 sentences on where the startup stands vs competitors,
 "feature_gaps": [{"gap": string, "who_has_it": [competitor names], "evidence": [citation ids]}] (max 6),
 "switching_opportunities": [{"from": competitor, "pain": what their customers complain about, "pitch": how the startup wins them, "evidence": [ids]}] (max 4),
 "pricing_opportunities": [{"insight": string, "evidence": [ids]}] (max 3),
 "ideas": [{"title": short imperative, "description": 1-2 sentences, "rationale": why now, tied to the evidence, "evidence": [ids], "impact": 1-5, "effort": 1-5 (5 = hardest), "confidence": 1-5}] (5-7 ideas)}
Every item must cite evidence ids that exist in the research. Be specific to these companies, never generic advice.`;

async function analyzeGaps(llm: LLM | null, me: Profile, intel: CompetitorIntel[], complaints: Complaint[], nSources: number): Promise<{ a: Analysis; cost: number }> {
  const research = {
    startup: { name: me.name, one_liner: me.one_liner, category: me.category, audience: me.audience, key_features: me.key_features, pricing: me.pricing, differentiators: me.differentiators, src: me.sources },
    competitors: intel.map((c) => ({ name: c.name, positioning: c.positioning, key_features: c.key_features, pricing: c.pricing, recent_launches: c.recent_launches, strengths: c.strengths, weaknesses: c.weaknesses, src: c.sources })),
    complaints,
  };
  const empty: Analysis = { summary: '', feature_gaps: [], switching_opportunities: [], pricing_opportunities: [], ideas: [] };
  if (llm) {
    const j = await askJson(llm, GAP_SYSTEM, clip(JSON.stringify(research), Math.floor(llm.contextChars * 1.1)), 6000);
    return { a: toAnalysis(j) ?? empty, cost: 0 };
  }
  if (MOCK) return { a: { ...empty, summary: 'Mock analysis', ideas: [{ title: 'Mock idea', description: '', rationale: '', evidence: [1], impact: 3, effort: 2, confidence: 3, score: 4.5 }] }, cost: 0 };
  // Olostep-only: Answers reasons over the research we pass in.
  const r = await olo<any>('/answers', {
    task: `${GAP_SYSTEM}\nReturn the JSON object as a string in the field "analysis_json". Research (sources numbered 1-${nSources}):\n${clip(JSON.stringify(research), 3500)}`,
    json_format: { analysis_json: '' },
  });
  const j = parseJsonContent(r?.result?.json_content) as any;
  return { a: toAnalysis(typeof j?.analysis_json === 'string' ? parseJsonObject(j.analysis_json) : j?.analysis_json ?? j) ?? empty, cost: CREDITS.answer };
}

function toAnalysis(j: any): Analysis | null {
  if (!j || typeof j !== 'object') return null;
  const ids = (v: any) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isFinite(n)) : []);
  const n15 = (v: any) => Math.min(5, Math.max(1, Math.round(Number(v) || 3)));
  const ideas: Idea[] = (Array.isArray(j.ideas) ? j.ideas : []).map((i: any) => {
    const impact = n15(i?.impact), effort = n15(i?.effort), confidence = n15(i?.confidence);
    return { title: String(i?.title ?? ''), description: String(i?.description ?? ''), rationale: String(i?.rationale ?? ''), evidence: ids(i?.evidence), impact, effort, confidence, score: Math.round(((impact * confidence) / effort) * 10) / 10 };
  }).filter((i: Idea) => i.title);
  ideas.sort((a, b) => b.score - a.score);
  return {
    summary: String(j.summary ?? ''),
    feature_gaps: (Array.isArray(j.feature_gaps) ? j.feature_gaps : []).map((g: any) => ({ gap: String(g?.gap ?? ''), who_has_it: Array.isArray(g?.who_has_it) ? g.who_has_it.map(String) : [], evidence: ids(g?.evidence) })).filter((g: any) => g.gap),
    switching_opportunities: (Array.isArray(j.switching_opportunities) ? j.switching_opportunities : []).map((s: any) => ({ from: String(s?.from ?? ''), pain: String(s?.pain ?? ''), pitch: String(s?.pitch ?? ''), evidence: ids(s?.evidence) })).filter((s: any) => s.pain),
    pricing_opportunities: (Array.isArray(j.pricing_opportunities) ? j.pricing_opportunities : []).map((p: any) => ({ insight: String(p?.insight ?? ''), evidence: ids(p?.evidence) })).filter((p: any) => p.insight),
    ideas,
  };
}

/** Critic for the analysis: drop citation ids that don't exist, then drop gaps/opportunities/ideas left with no evidence. */
function critiqueAnalysis(a: Analysis, valid: Set<number>): { a: Analysis; note: string } {
  let dropped = 0, fixed = 0;
  const clean = <T extends { evidence: number[] }>(xs: T[]) =>
    xs.map((x) => { const ev = x.evidence.filter((n) => valid.has(n)); fixed += x.evidence.length - ev.length; return { ...x, evidence: [...new Set(ev)] }; })
      .filter((x) => (x.evidence.length ? true : (dropped++, false)));
  const out: Analysis = {
    summary: a.summary,
    feature_gaps: clean(a.feature_gaps),
    switching_opportunities: clean(a.switching_opportunities),
    pricing_opportunities: clean(a.pricing_opportunities),
    ideas: clean(a.ideas),
  };
  return { a: out, note: dropped || fixed ? `${dropped} uncited items dropped, ${fixed} bad citations removed` : 'every item cited' };
}

// ---------- 6. Implementation plans ----------

const PLAN_SYSTEM = `You are a startup CTO/PM writing implementation plans for product ideas. For each idea return a realistic plan for a small team. Return JSON:
{"plans": [{"idea": exact idea title,
  "goal": one sentence with a measurable outcome,
  "phases": [{"name": string, "duration": e.g. "1 week", "steps": string[] (3-5 concrete steps)}] (3-4 phases: discovery/validation, build, launch, iterate),
  "bottlenecks": [{"bottleneck": a specific risk or blocker (technical, data, go-to-market, team, legal), "solution": how to remove or reduce it}] (3-4),
  "success_metrics": string[] (2-4),
  "first_week": string[] (3 tasks to start Monday)}]}
Be specific to the startup and the evidence behind each idea; avoid generic advice.`;

async function planIdeas(llm: LLM | null, me: Profile, ideas: Idea[], a: Analysis): Promise<{ plans: Plan[]; cost: number }> {
  if (!ideas.length) return { plans: [], cost: 0 };
  const brief = {
    startup: { name: me.name, one_liner: me.one_liner, audience: me.audience, key_features: me.key_features.slice(0, 6), pricing: me.pricing },
    ideas: ideas.map((i) => ({ title: i.title, description: i.description, rationale: i.rationale, impact: i.impact, effort: i.effort })),
    context: { feature_gaps: a.feature_gaps.map((g) => g.gap), switching: a.switching_opportunities.map((s) => `${s.from}: ${s.pain}`) },
  };
  let j: any;
  let cost = 0;
  if (llm) j = await askJson(llm, PLAN_SYSTEM, JSON.stringify(brief), 7000);
  else if (MOCK) j = { plans: ideas.map((i) => ({ idea: i.title, goal: 'mock', phases: [], bottlenecks: [], success_metrics: [], first_week: [] })) };
  else {
    const r = await olo<any>('/answers', { task: `${PLAN_SYSTEM}\nReturn the JSON object as a string in the field "plans_json".\n${clip(JSON.stringify(brief), 3000)}`, json_format: { plans_json: '' } });
    const x = parseJsonContent(r?.result?.json_content) as any;
    j = typeof x?.plans_json === 'string' ? parseJsonObject(x.plans_json) : x;
    cost = CREDITS.answer;
  }
  const arr = (v: any) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  const plans: Plan[] = (Array.isArray(j?.plans) ? j.plans : []).map((p: any) => ({
    idea: String(p?.idea ?? ''),
    goal: String(p?.goal ?? ''),
    phases: (Array.isArray(p?.phases) ? p.phases : []).map((ph: any) => ({ name: String(ph?.name ?? ''), duration: String(ph?.duration ?? ''), steps: arr(ph?.steps) })),
    bottlenecks: (Array.isArray(p?.bottlenecks) ? p.bottlenecks : []).map((b: any) => ({ bottleneck: String(b?.bottleneck ?? ''), solution: String(b?.solution ?? '') })).filter((b: any) => b.bottleneck),
    success_metrics: arr(p?.success_metrics),
    first_week: arr(p?.first_week),
  })).filter((p: Plan) => p.idea);
  return { plans, cost };
}

// ---------- 7. Snapshots and diff ----------

async function loadSnapshot(host: string): Promise<Snapshot | null> {
  try { return JSON.parse(await fs.readFile(path.join(SNAPSHOT_DIR, `${host}.json`), 'utf8')); } catch { return null; }
}
async function saveSnapshot(host: string, s: Snapshot) {
  await fs.mkdir(SNAPSHOT_DIR, { recursive: true });
  await fs.writeFile(path.join(SNAPSHOT_DIR, `${host}.json`), JSON.stringify(s, null, 2));
}

export function diffSnapshots(prev: Snapshot, cur: Snapshot): string[] {
  const out: string[] = [];
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const prevBy = new Map(prev.competitors.map((c) => [c.website, c]));
  for (const c of cur.competitors) {
    const p = prevBy.get(c.website);
    if (!p) { out.push(`New competitor on the radar: **${c.name}** (${c.website})`); continue; }
    // Compare the price points, not the wording (the model phrases the same pricing differently each run).
    const a = prices(p.pricing), b = prices(c.pricing);
    if (a.length && b.length && a.join() !== b.join()) out.push(`**${c.name}** pricing changed: ${a.join(', ')} → ${b.join(', ')} ("${clip(c.pricing, 140)}")`);
    // A launch is new when its source page wasn't cited last time.
    const oldUrls = new Set(p.launch_urls ?? []);
    (c.launch_urls ?? []).forEach((u, i) => { if (oldUrls.size && !oldUrls.has(u)) out.push(`**${c.name}** launched: ${c.launches[i] ?? u} (${u})`); });
  }
  for (const p of prev.competitors) if (!cur.competitors.some((c) => c.website === p.website)) out.push(`No longer in the top competitors: ${p.name}`);
  const oldThemes = new Set(prev.complaint_themes.map(norm));
  if (oldThemes.size) for (const t of cur.complaint_themes) if (!oldThemes.has(norm(t))) out.push(`New complaint theme: ${t}`);
  return out;
}

/** Price points in a pricing string, e.g. "$10/user/mo ... $16" -> ["$10", "$16"]. */
function prices(s: string): string[] {
  return [...new Set((s.match(/[$€£]\s?\d+(?:[.,]\d+)?/g) ?? []).map((x) => x.replace(/\s/g, '')))].sort();
}

// ---------- Report ----------

function renderReport(x: {
  me: Profile; website: string; intel: CompetitorIntel[]; complaints: Complaint[]; analysis: Analysis; plans: Plan[];
  changes: string[]; prev: Snapshot | null; sources: Src[]; writer: string;
}): string {
  const { me, intel, complaints, analysis: a, plans } = x;
  const cite = (ids: (number | undefined)[]) => [...new Set(ids.filter((n): n is number => !!n))].map((n) => `[${n}]`).join('');
  const cell = (s: string) => (s || '—').replace(/\|/g, '/').replace(/\n/g, ' ');
  const L: string[] = [];

  L.push(`# Strategy brief: ${me.name}`);
  if (a.summary) L.push(`**${normalizeCitations(a.summary)}**`);
  L.push(`Website: ${x.website} · Competitors analyzed: ${intel.map((c) => c.name).join(', ')} · ${new Date().toUTCString().slice(0, 16)}`);

  if (x.prev) {
    L.push(`## Changes since last run (${x.prev.at.slice(0, 10)})`);
    L.push(x.changes.length ? x.changes.map((c) => `- ${c}`).join('\n') : '- No changes in competitor pricing, launches or complaint themes.');
  }

  L.push(`## Your product`);
  L.push([
    me.one_liner && `- **What it is:** ${me.one_liner} ${cite(me.sources.slice(0, 1))}`,
    me.audience && `- **For:** ${me.audience}`,
    me.key_features.length && `- **Key features:** ${me.key_features.join(', ')} ${cite(me.sources)}`,
    me.pricing && `- **Pricing:** ${me.pricing}`,
    me.differentiators.length && `- **Differentiators:** ${me.differentiators.join('; ')}`,
  ].filter(Boolean).join('\n'));

  L.push(`## Competitor landscape`);
  L.push(`| Competitor | Positioning | Pricing | Recent launches |\n|---|---|---|---|\n${intel
    .map((c) => `| [${c.name}](${c.website}) | ${cell(c.positioning)} ${cite(c.sources.slice(0, 1))} | ${cell(c.pricing)} | ${cell(c.recent_launches.map((l) => `${l.what}${l.when ? ` (${l.when})` : ''} ${cite([l.source])}`).join('; '))} |`)
    .join('\n')}`);
  for (const c of intel) {
    if (!c.strengths.length && !c.weaknesses.length) continue;
    L.push(`**${c.name}**: strengths: ${c.strengths.join('; ') || '—'}. Weaknesses: ${c.weaknesses.join('; ') || '—'} ${cite(c.sources)}`);
  }

  L.push(`## What customers complain about`);
  if (!complaints.length) L.push('_No complaints found in forums or reviews._');
  else {
    const by = new Map<string, Complaint[]>();
    complaints.forEach((c) => by.set(c.about, [...(by.get(c.about) ?? []), c]));
    for (const [who, cs] of by) L.push(`**${who}**\n${cs.map((c) => `- _${c.theme}_: ${c.detail} [${c.source}]`).join('\n')}`);
  }

  L.push(`## Feature gaps`);
  L.push(a.feature_gaps.map((g) => `- **${g.gap}**${g.who_has_it.length ? ` (${g.who_has_it.join(', ')} have it)` : ''} ${cite(g.evidence)}`).join('\n') || '_None found._');

  L.push(`## Switching opportunities`);
  L.push(a.switching_opportunities.map((s) => `- **From ${s.from}:** ${s.pain} → _${s.pitch}_ ${cite(s.evidence)}`).join('\n') || '_None found._');

  if (a.pricing_opportunities.length) {
    L.push(`## Pricing opportunities`);
    L.push(a.pricing_opportunities.map((p) => `- ${p.insight} ${cite(p.evidence)}`).join('\n'));
  }

  L.push(`## Ranked enhancement ideas`);
  L.push(`Score = impact × confidence ÷ effort (each 1-5).\n\n| # | Idea | Impact | Effort | Confidence | Score | Evidence |\n|---|---|---|---|---|---|---|\n${a.ideas
    .map((i, k) => `| ${k + 1} | **${cell(i.title)}**: ${cell(i.description)} | ${i.impact} | ${i.effort} | ${i.confidence} | **${i.score}** | ${cite(i.evidence)} |`)
    .join('\n')}`);

  L.push(`## Implementation plans`);
  if (!plans.length) L.push('_No plans generated._');
  plans.forEach((p, k) => {
    const idea = a.ideas.find((i) => i.title === p.idea);
    L.push(`### ${k + 1}. ${p.idea}`);
    if (p.goal) L.push(`**Goal:** ${p.goal}${idea ? ` · _Why:_ ${idea.rationale} ${cite(idea.evidence)}` : ''}`);
    L.push(p.phases.map((ph, i) => `${i + 1}. **${ph.name}** (${ph.duration})\n${ph.steps.map((s) => `   - ${s}`).join('\n')}`).join('\n'));
    if (p.bottlenecks.length) L.push(`| Bottleneck | How to solve it |\n|---|---|\n${p.bottlenecks.map((b) => `| ${cell(b.bottleneck)} | ${cell(b.solution)} |`).join('\n')}`);
    if (p.success_metrics.length) L.push(`**Success metrics:** ${p.success_metrics.join('; ')}`);
    if (p.first_week.length) L.push(`**First week:** ${p.first_week.map((t, i) => `${i + 1}) ${t}`).join(' ')}`);
  });

  L.push(`## Sources`);
  L.push(x.sources.map((s) => `${s.n}. [${s.title.replace(/[[\]]/g, '')}](${s.url})`).join('\n'));
  L.push(`_Web research by Olostep. Analysis by ${x.writer}. Every gap, opportunity and idea cites the sources above; uncited ones are dropped._`);
  return L.join('\n\n');
}

// ---------- helpers ----------

async function askJson(llm: LLM, system: string, user: string, maxTokens = 4000): Promise<any> {
  try {
    const res = await llm.chat({ system, messages: [{ role: 'user', content: user }], json: true, maxTokens });
    return parseJsonObject(res.text);
  } catch (e: any) {
    // Groq's JSON mode rejects output that isn't strictly valid JSON (json_validate_failed): retry once in plain mode and parse leniently.
    if (!/json_validate_failed|Failed to generate JSON/i.test(String(e?.message))) throw e;
    const res = await llm.chat({ system: `${system}\nReply with the JSON object only.`, messages: [{ role: 'user', content: user }], maxTokens });
    return parseJsonObject(res.text);
  }
}

/** Write the last run's intermediate data to .data/strategy/debug-<step>.json (gitignored) for troubleshooting. */
async function debugDump(step: string, data: unknown) {
  try { await fs.mkdir(SNAPSHOT_DIR, { recursive: true }); await fs.writeFile(path.join(SNAPSHOT_DIR, `debug-${step}.json`), JSON.stringify(data, null, 2)); } catch {}
}

/** Space out parallel worker calls a little so they don't all hit one model's per-minute budget at once. */
const stagger = (i: number) => new Promise((r) => setTimeout(r, Math.floor(i / 2) * 4000));
