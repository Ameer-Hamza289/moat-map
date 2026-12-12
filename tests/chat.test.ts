import { describe, it, expect } from 'vitest';
import { buildFollowUpGoal, subjectOf, type Turn } from '../app/analyze/chat';
import { rankIdeas } from '../app/analyze/brief-data';
import fixture from './fixtures/strategy-final.json';

const t = (o: Partial<Turn>): Turn => ({ id: 'x', kind: 'followup', text: '', steps: [], final: null, error: null, credits: 0, startedAt: 0, elapsedMs: 0, running: false, collapsed: false, ...o });
const first = t({ kind: 'strategy', text: 'cal.com', final: fixture });
const fu = (c: string) => t({ final: { type: 'final', text: c.repeat(3000) } });
const st = (fixture as any).strategy;

describe('chat model', () => {
  it('subjectOf', () => {
    expect(subjectOf([first])).toBe('cal.com');
    expect(subjectOf([])).toBe('');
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
    expect(html.match(/<b>Done<\/b>/g)).toHaveLength(1);
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toContain('Session');
    expect(html).not.toMatch(/Olostep|LLM|Groq|\/v1\//);
  });
});
