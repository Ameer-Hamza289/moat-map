import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { deriveRun, TOOL_INFO, type Step } from '../app/analyze/run-view';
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
    for (const n of ['profile_product', 'gap_analysis', 'plan_implementation', 'compare', 'synthesize']) expect(TOOL_INFO[n]).toMatchObject({ actor: 'llm', endpoint: 'LLM' });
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
    expect(v.caption).toMatch(/^Olostep/);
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
    expect(v.stages[2].fallbacks).toHaveLength(1);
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
  it('target strips scheme and www', () => {
    const v = deriveRun([call('a', 'read_url', { url: 'https://www.calendly.com/pricing' })], { strategy: false, running: true });
    expect(v.calls[0].target).toBe('calendly.com/pricing');
    expect(v.caption).toBe('Olostep · Reading page calendly.com/pricing');
  });
});

describe('RunView', () => {
  const props = (o: object = {}) => ({
    view: deriveRun(mid, { strategy: true, running: true }), running: true, elapsedMs: 48000, credits: 23,
    writer: 'Groq (gpt-oss-120b)', sources: 9, input: 'cal.com', done: false, collapsed: false, onToggle() {}, ...o,
  });
  it('renders stages, actors, calls and the meter mid-run', () => {
    const html = renderToString(createElement(RunView, props()));
    for (const l of ['Read your site', 'Find your competitors', 'Research each competitor', 'Collect customer complaints', 'Find gaps and rank ideas', 'Draft implementation plans']) expect(html).toContain(l);
    for (const t of ['Olostep', 'LLM', '/v1/scrapes', 'of 250 credits']) expect(html).toContain(t);
    expect(html).toContain('aria-label="Who is working right now"');
  });
  it('collapses to one summary line when done', () => {
    const html = renderToString(createElement(RunView, props({
      running: false, done: true, collapsed: true, finalCost: { olostepCalls: 41, llmCalls: 9, ms: 161000, credits: 118 },
    })));
    expect(html).toContain('41 Olostep calls · 9 LLM calls · 118 credits · 2m 41s');
    expect(html).not.toContain('Read your site');
    expect(html).toContain('Show steps');
    expect(html).not.toContain('every claim links to a page'); // folded: compact meter, no tall side column
  });
  it('research run can fold its steps again after reopening them', () => {
    const view = deriveRun([call('a', 'web_search', { query: 'x' }, true)], { strategy: false, running: false });
    const html = renderToString(createElement(RunView, props({ view, running: false, done: true, collapsed: false })));
    expect(html).toContain('Hide steps');
    expect(html).toContain('POST /v1/searches');
  });
});
