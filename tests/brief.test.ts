import { describe, it, expect } from 'vitest';
import { sourceFor, rankIdeas, planFor, sectionsFor } from '../app/analyze/brief-data';
import fixture from './fixtures/strategy-final.json';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Brief from '../app/analyze/Brief';

const idea = (title: string, score: number) => ({ title, description: '', rationale: '', evidence: [], impact: 1, effort: 1, confidence: 1, score });
const strat = (o: any = {}) => ({ competitors: [], changes: [], analysis: { summary: 's', ideas: [idea('a', 1)], feature_gaps: [], switching_opportunities: [], pricing_opportunities: [] }, ...o }) as any;

describe('sourceFor', () => {
  const list = ['https://www.g2.com/x', 'https://reddit.com/r/a'];
  it('maps citation to url and host', () => {
    expect(sourceFor(list, 2)).toEqual({ n: 2, url: 'https://reddit.com/r/a', host: 'reddit.com' });
    expect(sourceFor(list, 1)?.host).toBe('g2.com');
  });
  it('null when out of range or not an integer', () => {
    expect(sourceFor(list, 0)).toBeNull();
    expect(sourceFor(list, 3)).toBeNull();
    expect(sourceFor(list, 1.5)).toBeNull();
  });
  it('raw url as host when unparseable', () => {
    expect(sourceFor(['nope'], 1)).toEqual({ n: 1, url: 'nope', host: 'nope' });
  });
});

describe('rankIdeas', () => {
  it('sorts by score desc without mutating', () => {
    const ideas = [idea('x', 0.51), idea('y', 0.92), idea('z', 0.74)];
    expect(rankIdeas(ideas).map(i => i.title)).toEqual(['y', 'z', 'x']);
    expect(ideas[0].title).toBe('x');
  });
});

describe('planFor', () => {
  const plans = [{ idea: 'same-day support on the team plan' }] as any;
  it('matches loosely', () => expect(planFor(plans, idea('Same-day support', 1))).toBe(plans[0]));
  it('null for unrelated', () => expect(planFor(plans, idea('Dark mode', 1))).toBeNull());
  it('null when either side is empty', () => {
    expect(planFor(plans, idea('  ', 1))).toBeNull();
    expect(planFor([{ idea: '' }] as any, idea('Dark mode', 1))).toBeNull();
  });
});

describe('sectionsFor', () => {
  it('drops empty sections', () => {
    expect(sectionsFor(strat(), 0).map(s => s.id)).toEqual(['summary', 'ideas']);
  });
  it('includes market, competitors, changes, sources when present', () => {
    const s = strat({ competitors: [{}], changes: ['c'], analysis: { summary: '', ideas: [], feature_gaps: [], switching_opportunities: [], pricing_opportunities: [{}] } });
    expect(sectionsFor(s, 2)).toEqual([
      { id: 'market', label: 'Market' }, { id: 'competitors', label: 'Competitors' },
      { id: 'changes', label: 'Changes' }, { id: 'sources', label: 'Sources' },
    ]);
  });
});

describe('strategy-final fixture', () => {
  const f = fixture as any;
  const s = f.strategy;
  it('has no dangling citations', () => {
    const a = s.analysis;
    const cites: number[] = [
      ...s.profile.sources,
      ...s.competitors.flatMap((c: any) => [...c.sources, ...c.recent_launches.map((l: any) => l.source).filter((n: any) => n != null)]),
      ...[...a.feature_gaps, ...a.switching_opportunities, ...a.pricing_opportunities, ...a.ideas].flatMap((x: any) => x.evidence),
    ];
    expect(cites.length).toBeGreaterThan(20);
    for (const n of cites) expect(sourceFor(f.sources, n), `citation ${n}`).not.toBeNull();
  });
  it('fills every section and gives the top three ideas a plan', () => {
    expect(sectionsFor(s, f.sources.length).map(x => x.id)).toEqual(['summary', 'ideas', 'market', 'competitors', 'changes', 'sources']);
    expect(rankIdeas(s.analysis.ideas).slice(0, 3).every((i: any) => planFor(s.plans, i))).toBe(true);
  });
});

describe('Brief', () => {
  it('renders a dangling citation as a muted chip with no link', () => {
    const f = structuredClone(fixture) as any;
    f.strategy.analysis.pricing_opportunities[0].evidence = [1, 99];
    const html = renderToString(createElement(Brief, { final: f, onCopy() {}, onDownload() {}, copied: false }));
    expect(html).toContain('aria-label="Source 99: not found"');
    expect(html).not.toContain('href="#src-99"');
    expect(html).toContain('href="#src-1"');
  });
  it('cites the profile one-liner and renders the open plan', () => {
    const html = renderToString(createElement(Brief, { final: fixture as any, onCopy() {}, onDownload() {}, copied: false }));
    const line = html.slice(html.indexOf((fixture as any).strategy.profile.one_liner));
    expect(line.slice(0, line.indexOf('</p>'))).toContain('href="#src-1"');
    expect(html).toContain('id="plan-0"');
  });
});

import { quadrantOf } from '../app/analyze/brief-data';
describe('quadrantOf', () => {
  it('sorts ideas by impact and effort', () => {
    expect(quadrantOf({ impact: 4, effort: 1 })).toBe('quick');
    expect(quadrantOf({ impact: 5, effort: 3 })).toBe('bet');
    expect(quadrantOf({ impact: 2, effort: 2 })).toBe('extra');
    expect(quadrantOf({ impact: 2, effort: 4 })).toBe('skip');
  });
});
