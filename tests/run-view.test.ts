import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { deriveRun, publicError, FALLBACK_NOTE, TOOL_INFO, type Step } from '../app/analyze/run-view';
import RunView from '../app/analyze/RunView';

const call = (id: string, name: string, input: unknown = {}, ok?: boolean): Step =>
  ({ kind: 'tool', id, name, input, ...(ok === undefined ? {} : { ok, summary: 's', credits: 1 }) });
const text = (t: string): Step => ({ kind: 'text', text: t });

const mid: Step[] = [
  text('Plan: Budget: 250 credits'),
  call('a', 'list_site_urls', { url: 'https://www.calendly.com' }, true),
  call('b', 'read_url', { url: 'https://www.calendly.com/pricing' }, true),
  call('c', 'profile_product', { url: 'x' }, true),
  call('d', 'find_competitors', { query: 'q' }, true),
  call('e', 'research_competitor', { url: 'https://a.com' }, true),
  call('f', 'research_competitor', { url: 'https://b.com' }),
];

describe('TOOL_INFO', () => {
  it('maps endpoints, actors and stages', () => {
    expect(TOOL_INFO.find_website).toMatchObject({ actor: 'olostep', endpoint: '/v1/searches', stage: 'site' });
    expect(TOOL_INFO.list_site_urls.endpoint).toBe('/v1/maps');
    expect(TOOL_INFO.read_url.endpoint).toBe('/v1/scrapes');
    expect(TOOL_INFO.find_competitors).toMatchObject({ endpoint: '/v1/answers', stage: 'competitors' });
    expect(TOOL_INFO.quick_answer.endpoint).toBe('/v1/answers');
    for (const n of ['news_search', 'web_search']) expect(TOOL_INFO[n].endpoint).toBe('/v1/searches');
    for (const n of ['extract', 'hiring_signals']) expect(TOOL_INFO[n].endpoint).toBe('/v1/scrapes');
    for (const n of ['profile_product', 'gap_analysis', 'plan_implementation', 'compare']) expect(TOOL_INFO[n]).toMatchObject({ actor: 'llm', endpoint: 'LLM' });
    expect(TOOL_INFO.synthesize).toMatchObject({ actor: 'olostep', endpoint: '/v1/answers' });
    expect(TOOL_INFO.research_competitor).toMatchObject({ actor: 'both', endpoint: '/v1/scrapes', stage: 'research' });
    expect(TOOL_INFO.mine_complaints).toMatchObject({ actor: 'both', endpoint: '/v1/searches', stage: 'complaints' });
    expect(TOOL_INFO.critic).toMatchObject({ actor: 'code', endpoint: 'check' });
    expect(TOOL_INFO.gap_analysis.stage).toBe('gaps');
    expect(TOOL_INFO.plan_implementation.stage).toBe('plans');
    expect(TOOL_INFO.profile_product.stage).toBe('site');
  });
});

describe('deriveRun', () => {
  it('strategy mid-run', () => {
    const v = deriveRun(mid, { strategy: true, running: true });
    expect(v.stages.map((s) => s.status)).toEqual(['done', 'done', 'working', 'waiting', 'waiting', 'waiting']);
    expect(v.active).toBe('olostep');
    expect(v.creditCap).toBe(250);
    expect(v.olostepCalls).toBe(5);
    expect(v.llmCalls).toBe(3);
    expect(v.caption).toMatch(/^Web · /);
    expect(v.stages[4].actors).toEqual(['llm']);
  });
  it('stopped run', () => {
    const v = deriveRun(mid, { strategy: true, running: false });
    expect(v.stages[2].status).toBe('stopped');
    expect(v.calls[5].status).toBe('stopped');
    expect(v.active).toBeNull();
  });
  it('failed vs mixed stage', () => {
    const f = deriveRun([call('a', 'read_url', {}, false), call('b', 'list_site_urls', {}, false)], { strategy: true, running: true });
    expect(f.stages[0].status).toBe('failed');
    const m = deriveRun([call('a', 'read_url', {}, false), call('b', 'list_site_urls', {}, true)], { strategy: true, running: true });
    expect(m.stages[0].status).toBe('done');
  });
  it('routes LLM fallback notices to the last stage', () => {
    const v = deriveRun([...mid, text('LLM provider unavailable, so "x" ran on Olostep')], { strategy: true, running: true });
    expect(v.stages[2].fallbacks).toEqual([FALLBACK_NOTE]);
    expect(v.notes).toEqual([]);
  });
  it('strategy notes keep only notices', () => {
    const v = deriveRun([text('Plan: x. Budget: 250 credits'), text('Resuming run abc: reusing site, profile')], { strategy: true, running: true });
    expect(v.notes).toEqual(['Resuming run abc: reusing site, profile']);
  });
  it('unknown tool', () => {
    const v = deriveRun([call('z', 'brand_new_tool', {}, true)], { strategy: true, running: true });
    expect(v.calls[0]).toMatchObject({ actor: 'code', endpoint: 'brand_new_tool', label: 'brand_new_tool' });
  });
  it('non-strategy', () => {
    const v = deriveRun([text('hello'), call('a', 'web_search', { query: 'x' }, true), call('b', 'critic', { check: 'c' }, true)], { strategy: false, running: false });
    expect(v.stages).toEqual([]);
    expect(v.calls).toHaveLength(2);
    expect(v.notes).toEqual(['hello']);
    expect(v.creditCap).toBeNull();
  });
  it('research loop with an LLM: relay stays on the LLM between calls', () => {
    const steps = [call('a', 'web_search', { query: 'x' }, true)];
    const on = deriveRun(steps, { strategy: false, running: true });
    expect(on.active).toBe('llm');
    expect(on.caption).toBe('Analysis · reading results and writing the report');
    const off = deriveRun(steps, { strategy: false, running: true, llm: false });
    expect(off.active).toBeNull();
    expect(off.caption).toBeNull();
    expect(deriveRun(steps, { strategy: false, running: false }).active).toBeNull();
  });
  it('target strips scheme and www', () => {
    const v = deriveRun([call('a', 'read_url', { url: 'https://www.calendly.com/pricing' })], { strategy: false, running: true });
    expect(v.calls[0].target).toBe('calendly.com/pricing');
    expect(v.caption).toBe('Web · Reading page calendly.com/pricing');
    expect(v.calls[0].verb).toBe('Read');
  });
});

describe('RunView', () => {
  const props = (o: object = {}) => ({
    view: deriveRun(mid, { strategy: true, running: true }), running: true, elapsedMs: 48000, credits: 23,
    sources: 9, done: false, collapsed: false, onToggle() {}, ...o,
  });
  it('lists only the stages that have started, one plain-English step per call', () => {
    const html = renderToString(createElement(RunView, props()));
    for (const l of ['Read your site', 'Find your competitors', 'Research each competitor', 'Mapping the site', 'Researching competitor']) expect(html).toContain(l);
    for (const l of ['Find the gaps', 'Rank the ideas', 'Draft implementation plans']) expect(html).not.toContain(l); // not started yet
    for (const t of ['23 of 250 credits', 'role="log"', 'role="status"', 'aria-label="Done"', 'aria-label="Working"']) expect(html).toContain(t);
    expect(html).not.toMatch(/>web<|>ai<|>read</); // no log tags
  });
  it('steps keep arrival order and show their timing', () => {
    const steps: Step[] = [
      { kind: 'tool', id: 'a', name: 'read_url', input: { url: 'https://cal.com' }, summary: 'Read 3 pages', credits: 3, ok: true, at: 2000, doneAt: 4500 },
      { kind: 'text', text: 'Resuming run', at: 5000 },
      { kind: 'tool', id: 'b', name: 'find_competitors', input: { query: 'q' }, at: 61000 },
    ];
    const v = deriveRun(steps, { strategy: true, running: true });
    expect(v.lines.map((l) => l.type)).toEqual(['stage', 'call', 'note', 'stage', 'call']);
    expect(v.calls[0].ms).toBe(2500);
    const html = renderToString(createElement(RunView, props({ view: v, elapsedMs: 64000 })));
    for (const t of ['Read 3 pages', '3 credits · 2.5s', '3.0s', 'Resuming run', '1:04']) expect(html).toContain(t);
  });
  it('folds to one "Worked for" line when done', () => {
    const html = renderToString(createElement(RunView, props({
      running: false, done: true, collapsed: true, finalCost: { olostepCalls: 41, llmCalls: 9, ms: 161000, credits: 118 },
    })));
    expect(html).toContain('Worked for 2m 41s · 6 steps · 118 credits');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('Read your site');
  });
  it('a finished run can be reopened', () => {
    const view = deriveRun([call('a', 'web_search', { query: 'x' }, true)], { strategy: false, running: false });
    const html = renderToString(createElement(RunView, props({ view, running: false, done: true, collapsed: false })));
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('Searching the web');
  });
});

describe('no vendor names on screen', () => {
  const vendor = /Olostep|LLM|Groq|\/v1\//;
  const base = { running: true, elapsedMs: 1000, credits: 5, sources: 2, done: false, collapsed: false, onToggle() {} };
  it('RunView mid-run and done render no vendor words', () => {
    const noisy: Step[] = [
      ...mid,
      text('LLM provider unavailable, so "x" ran on Olostep (llm_extract / Answers) instead.'),
      { kind: 'tool', id: 'g', name: 'gap_analysis', input: {}, summary: 'Comparison written by Groq', credits: 0, ok: true },
    ];
    const live = renderToString(createElement(RunView, { ...base, view: deriveRun(noisy, { strategy: true, running: true }) }));
    expect(live).not.toMatch(vendor);
    const done = renderToString(createElement(RunView, {
      ...base, running: false, done: true, collapsed: false, view: deriveRun(noisy, { strategy: true, running: false }),
      finalCost: { olostepCalls: 41, llmCalls: 9, ms: 161000, credits: 118 },
    }));
    expect(done).not.toMatch(vendor);
  });
  it('publicError swaps provider and vendor names', () => {
    expect(publicError('Groq declined this request.')).toBe('The analysis service declined this request.');
    expect(publicError('Claude: timeout after 120000 ms')).toBe('The analysis service: timeout after 120000 ms');
    expect(publicError('Could not read x. Progress is saved (completed: site); resume with {"resume":"abc"}.')).toBe('Could not read x');
    expect(publicError('Plan: read its key pages with Olostep, then Olostep Answers writes a cited report.')).not.toMatch(vendor);
    expect(publicError('Could not read cal.com.')).toBe('Could not read cal.com.');
    // The failover report from a real run: no provider or model names may reach the screen.
    const leaked = '0 predictions (skipped: alisketchez: No analysis provider available: groq:qwen/qwen3.8-27b: circuit open | groq:openai/gpt-oss-120b: circuit open | groq:openai/gpt-oss-20b: circuit open)';
    expect(publicError(leaked)).toBe('0 predictions (skipped: alisketchez: the analysis service is unavailable right now)');
    expect(publicError('anthropic:claude-x: timeout')).not.toMatch(/anthropic|claude|groq|gpt|qwen/i);
  });
});

describe('plain-English steps', () => {
  it('a description run shows no raw JSON and no doubled caption', () => {
    const steps: Step[] = [
      call('profile', 'profile_from_description', { description: 'I sell family art from Lahore' }, true),
      call('comp', 'find_competitors', { query: 'closest competitors of Family Art (custom artwork)' }),
    ];
    const v = deriveRun(steps, { strategy: true, running: true });
    expect(v.calls[0].label).toBe('Understanding your business');
    expect(v.calls[0].target).toBe('I sell family art from Lahore');
    expect(v.caption).toBe('Web · Finding your competitors');
    expect(deriveRun([call('z', 'mystery', { foo: 1 })], { strategy: false, running: true }).calls[0].target).toBe('');
    const html = renderToString(createElement(RunView, { view: v, running: true, elapsedMs: 3000, credits: 0, done: false, collapsed: false, onToggle() {} }));
    expect(html).not.toContain('&quot;description&quot;');
    expect(html).toContain('Understanding your business');
  });
});
