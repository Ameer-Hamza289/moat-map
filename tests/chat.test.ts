import { describe, it, expect } from 'vitest';
import { buildFollowUpGoal, httpError, subjectOf, type Turn } from '../app/analyze/chat';
import { rankIdeas } from '../app/analyze/brief-data';
import fixture from './fixtures/strategy-final.json';

const t = (o: Partial<Turn>): Turn => ({ id: 'x', kind: 'followup', text: '', steps: [], final: null, error: null, credits: 0, startedAt: 0, elapsedMs: 0, running: false, collapsed: false, ...o });
const first = t({ kind: 'strategy', text: 'cal.com', final: fixture });
const fu = (c: string) => t({ final: { type: 'final', text: c.repeat(3000) } });
const st = (fixture as any).strategy;

describe('chat model', () => {
  it('subjectOf', () => {
    expect(subjectOf([first])).toBe(st.profile.name || 'cal.com');
    expect(subjectOf([])).toBe('');
    // A description, mid-run: the profiled name once the profile step is done, else the text cut short.
    const long = 'I am from Pakistan, I want to start a business on international level selling family art';
    expect(subjectOf([t({ kind: 'strategy', text: long })])).toBe(`${long.slice(0, 47).trimEnd()}…`);
    const profiled = t({ kind: 'strategy', text: long, steps: [{ kind: 'tool', id: 'profile', name: 'profile_from_description', input: {}, ok: true, summary: 'Family Art Studio: custom portraits' }] });
    expect(subjectOf([profiled])).toBe('Family Art Studio');
    expect(subjectOf([t({ kind: 'strategy', text: 'cal.com' })])).toBe('cal.com');
  });
  it('goal has question and context', () => {
    const q = 'What should we price the team plan at?';
    const g = buildFollowUpGoal([first], q);
    expect(g.startsWith(q)).toBe(true);
    expect(g).toContain('Context');
    expect(g).toContain('Cal.com');
    expect(g).toContain(st.analysis.summary);
    for (const c of st.competitors) { expect(g).toContain(c.name); expect(g).toContain(c.pricing); }
    const titles = rankIdeas(st.analysis.ideas).slice(0, 3).map((i: any) => i.title);
    const pos = titles.map((x: string) => g.indexOf(x));
    expect(pos.every((p: number) => p >= 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    expect(g).not.toContain('Olostep');
  });
  it('caps length, keeps last 2 follow-ups trimmed', () => {
    const g = buildFollowUpGoal([first, fu('a'), fu('b'), fu('c')], 'Q?');
    expect(g.length).toBeLessThanOrEqual(4000);
    expect(g.startsWith('Q?')).toBe(true);
    expect(g).not.toContain('a'.repeat(50));
    expect(g).toContain('b'.repeat(50));
    expect(g).toContain('c'.repeat(50));
    expect(g).not.toContain('b'.repeat(3000));
  });
  it('long question drops context first', () => {
    const q = 'q'.repeat(3900);
    const g = buildFollowUpGoal([first], q);
    expect(g.length).toBeLessThanOrEqual(4000);
    expect(g.startsWith(q)).toBe(true);
  });
  it('one/compare use final.text start', () => {
    const g = buildFollowUpGoal([t({ kind: 'one', text: 'stripe.com', final: { text: '  Stripe is a payments firm.  ' } })], 'Q?');
    expect(g).toContain('Stripe is a payments firm.');
  });
  it('names the site and who we is', () => {
    const g = buildFollowUpGoal([first], 'Q?');
    expect(g).toContain('Cal.com (cal.com)');
    expect(g).toContain('"we"/"our" means Cal.com');
  });
  it('partial strategy final does not throw', () => {
    const { competitors, ...rest } = st;
    expect(() => buildFollowUpGoal([t({ kind: 'strategy', text: 'cal.com', final: { strategy: rest } })], 'Q?')).not.toThrow();
  });
  it('question over max is capped', () => {
    expect(buildFollowUpGoal([first], 'q'.repeat(5000)).length).toBeLessThanOrEqual(4000);
  });
});

import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Thread from '../app/analyze/Thread';
import { count } from '../app/analyze/RunView';

describe('Thread', () => {
  it('renders a finished strategy turn and a running follow-up, no vendor words', () => {
    const turns = [
      t({ id: '1', kind: 'strategy', text: 'cal.com', final: fixture, credits: 118, collapsed: true, steps: [{ kind: 'tool', id: 'r', name: 'read_url', input: { url: 'https://cal.com' }, summary: 'ok', credits: 1, ok: true }] }),
      t({ id: '2', text: 'How does Calendly price enterprise?', running: true, steps: [{ kind: 'tool', id: 'w', name: 'web_search', input: { query: 'calendly enterprise pricing' } }] }),
    ];
    const html = renderToString(createElement(Thread, { turns, hasLlm: true, onToggle() {}, onRetry() {} }));
    expect(html).toContain('cal.com');
    expect(html).toContain('How does Calendly price enterprise?');
    expect(html).toContain('Cal.com');
    expect(html.match(/Worked for/g)).toHaveLength(1);
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).not.toContain('Session');
    expect(html).toContain('rounded-br-md'); // your message is a bubble
    expect(html).not.toMatch(/Olostep|LLM|Groq|\/v1\//);
  });
});

describe('fix round 1', () => {
  it('follow-up after a failed or stopped first turn still names the subject', () => {
    const s = buildFollowUpGoal([t({ kind: 'strategy', text: 'cal.com', error: 'x' })], 'Q?');
    expect(s).toContain('Company: cal.com');
    expect(s).toContain('"we"/"our" means cal.com');
    const o = buildFollowUpGoal([t({ kind: 'one', text: 'stripe.com', stopped: true })], 'Q?');
    expect(o).toContain('Company: stripe.com');
    expect(o).toContain('researching stripe.com');
  });
  it('a stopped turn says so calmly and offers Try again', () => {
    const turns = [t({ id: '1', kind: 'one', text: 'stripe.com', stopped: true, steps: [{ kind: 'tool', id: 'w', name: 'web_search', input: { query: 'x' } }] })];
    const html = renderToString(createElement(Thread, { turns, hasLlm: true, onToggle() {}, onRetry() {} }));
    expect(html).toContain('Stopped.');
    expect(html).toContain('Try again');
    expect(html).not.toContain('role="alert"');
  });
  it('follow-up done line drops zero counts, pluralizes, and has no duplicate meta line', () => {
    const steps = [{ kind: 'tool' as const, id: 'w', name: 'web_search', input: { query: 'x' }, summary: 's', credits: 2, ok: true }];
    const turns = [t({ id: '1', text: 'Q?', steps, credits: 2, elapsedMs: 7000, collapsed: true, final: { type: 'final', text: 'Answer [1]', sources: ['https://a.com'], credits: 2, steps: 3 } })];
    const html = renderToString(createElement(Thread, { turns, hasLlm: true, onToggle() {}, onRetry() {} }));
    expect(html).toContain('Worked for 7s · 1 step · 2 credits');
    expect(html).not.toContain('0 analysis');
    expect(html).toMatch(/1 step(?!s)/);
    expect(html).not.toContain('3 steps · 2 credits');
  });
});

describe('count', () => {
  it('pluralizes and drops zero unless kept', () => {
    expect(count(1, 'step')).toBe('1 step');
    expect(count(2, 'step')).toBe('2 steps');
    expect(count(0, 'x')).toBe('');
    expect(count(0, 'credit', true)).toBe('0 credits');
  });
});

describe('httpError', () => {
  it('maps statuses to calm messages, never the raw body', () => {
    expect(httpError(400, 'strategy')).toBe('Please enter a website or company name.');
    expect(httpError(400, 'followup')).toBe('Please shorten your question.');
    expect(httpError(401, 'one')).toBe('Your session expired. Sign in again.');
    expect(httpError(403, 'followup')).toBe('Your session expired. Sign in again.');
    expect(httpError(429, 'compare')).toBe('Too many requests. Wait a moment and try again.');
    expect(httpError(500, 'one')).toBe('Something went wrong on our side. Try again.');
  });
});
