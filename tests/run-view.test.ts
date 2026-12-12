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
  it('renders stages, actors, calls and the meter mid-run', () => {
    const html = renderToString(createElement(RunView, props()));
    for (const l of ['Read your site', 'Find your competitors', 'Research each competitor', 'Collect customer complaints', 'Find gaps and rank ideas', 'Draft implementation plans']) expect(html).toContain(l);
    for (const t of ['Web', 'Analysis', '>Read<', 'of 250 credits']) expect(html).toContain(t);
    expect(html).toContain('role="status"'); // one-line status instead of the relay strip
    expect(html).not.toContain('Who is working right now');
  });
  it('collapses to one summary line when done', () => {
    const html = renderToString(createElement(RunView, props({
      running: false, done: true, collapsed: true, finalCost: { olostepCalls: 41, llmCalls: 9, ms: 161000, credits: 118 },
    })));
    expect(html).toContain('41 web calls · 9 analysis steps · 118 credits · 2m 41s');
    expect(html).not.toContain('Read your site');
    expect(html).toContain('Show steps');
    expect(html).not.toContain('each one links to its source'); // folded: compact meter, no tall side column
  });
  it('research run can fold its steps again after reopening them', () => {
    const view = deriveRun([call('a', 'web_search', { query: 'x' }, true)], { strategy: false, running: false });
    const html = renderToString(createElement(RunView, props({ view, running: false, done: true, collapsed: false })));
    expect(html).toContain('Hide steps');
    expect(html).toContain('>Search<');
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
  });
});
