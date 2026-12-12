import { describe, expect, it } from 'vitest';
import { critiqueAnalysis, diffSnapshots, isLikelyRival, prices, toAnalysis, type Snapshot } from '../lib/strategy';
import { pickPages, normalizeUrl, nameFromHost, matchesName } from '../lib/company';
import { parseJsonObject } from '../lib/llm';

describe('toAnalysis', () => {
  it('ranks ideas by impact × confidence ÷ effort', () => {
    const a = toAnalysis({
      ideas: [
        { title: 'Hard', impact: 5, effort: 5, confidence: 3, evidence: [1] },
        { title: 'Quick win', impact: 3, effort: 1, confidence: 4, evidence: [1] },
      ],
    });
    expect(a.ideas.map((i) => [i.title, i.score])).toEqual([['Quick win', 12], ['Hard', 3]]);
  });
});

describe('critiqueAnalysis', () => {
  it('removes bad citation ids and drops items left without evidence', () => {
    const a = toAnalysis({
      feature_gaps: [{ gap: 'SSO', evidence: [1, 99] }, { gap: 'Made up', evidence: [42] }],
      ideas: [{ title: 'Add SSO', evidence: [2] }, { title: 'Vibes', evidence: [] }],
    });
    const { a: out, stats } = critiqueAnalysis(a, new Set([1, 2, 3]));
    expect(out.feature_gaps).toEqual([{ gap: 'SSO', who_has_it: [], evidence: [1] }]);
    expect(out.ideas.map((i) => i.title)).toEqual(['Add SSO']);
    expect(stats).toEqual({ proposed: 4, kept: 2, dropped: 2, badRefs: 2, refs: 4 });
  });
});

describe('diffSnapshots', () => {
  const base: Snapshot = {
    at: '2026-12-01T00:00:00Z', website: 'https://me.com',
    competitors: [{ name: 'Rival', website: 'https://rival.com', pricing: 'Pro $10/mo, Team $20/mo', launches: ['AI notes'], launch_urls: ['https://rival.com/blog/ai'] }],
    complaint_themes: ['Rival: pricing'], ideas: [],
  };
  it('reports nothing when only the wording changed', () => {
    const cur = { ...base, competitors: [{ ...base.competitors[0], pricing: 'Team plan is $20 per month; Pro costs $10', launches: ['AI meeting notes'] }] };
    expect(diffSnapshots(base, cur)).toEqual([]);
  });
  it('reports price changes, new launches, new competitors and new complaint themes', () => {
    const cur: Snapshot = {
      ...base,
      competitors: [
        { ...base.competitors[0], pricing: 'Pro $12/mo, Team $20/mo', launches: ['AI notes', 'Calendar sync'], launch_urls: ['https://rival.com/blog/ai', 'https://rival.com/blog/sync'] },
        { name: 'Newco', website: 'https://newco.io', pricing: '', launches: [] },
      ],
      complaint_themes: ['Rival: pricing', 'Rival: slow support'],
    };
    const d = diffSnapshots(base, cur).join('\n');
    expect(d).toContain('pricing changed: $10, $20 → $12, $20');
    expect(d).toContain('launched: Calendar sync');
    expect(d).toContain('Newco');
    expect(d).toContain('New complaint theme: Rival: slow support');
  });
  it('extracts sorted unique price points', () => {
    expect(prices('Free, $ 9/mo or $29 and €9')).toEqual(['$29', '$9', '€9']);
  });
});

describe('helpers', () => {
  it('picks the shallowest same-site page per key', () => {
    const urls = ['https://me.com/pricing', 'https://me.com/de/pricing', 'https://me.com/blog/pricing-update', 'https://other.com/pricing', 'https://me.com/about/team', 'https://me.com/about'];
    expect(pickPages('https://me.com', urls, ['pricing', 'about'])).toEqual([
      { key: 'pricing', url: 'https://me.com/pricing' },
      { key: 'about', url: 'https://me.com/about' },
    ]);
  });
  it('normalizes bare domains', () => {
    expect(normalizeUrl('cal.com')).toBe('https://cal.com');
  });
  it('parses JSON out of fenced or chatty model output', () => {
    expect(parseJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonObject('Sure! Here it is: {"a":2} hope that helps')).toEqual({ a: 2 });
    expect(parseJsonObject('nope')).toBeNull();
  });
});

describe('parseCompetitorList', async () => {
  const { parseCompetitorList } = await import('../lib/strategy');
  it('splits entries even without ";" between them', () => {
    const raw = "Fathom Analytics (usefathom.com) - identified as Plausible's closest direct competitor. Matomo (matomo.org) - open source, self-hosted. Simple Analytics (simpleanalytics.com) - privacy-first";
    const l = parseCompetitorList(raw);
    expect(l.map((c) => c.name)).toEqual(['Fathom Analytics', 'Matomo', 'Simple Analytics']);
    expect(l.map((c) => c.website)).toEqual(['usefathom.com', 'matomo.org', 'simpleanalytics.com']);
    expect(l[1].why).toBe('open source, self-hosted.');
  });
  it('handles the normal ";" form and numbered lists', () => {
    const l = parseCompetitorList('1. Jira (atlassian.com) - enterprise; 2. Shortcut (shortcut.com) - startups');
    expect(l.map((c) => c.name)).toEqual(['Jira', 'Shortcut']);
    expect(l[0].why).toBe('enterprise');
  });
});

describe('competitor discovery guards', () => {
  it('names hosts with two-part suffixes', () => {
    expect(nameFromHost('https://www.mirror.co.uk')).toBe('Mirror');
    expect(nameFromHost('https://blackcamels.com.pk/x')).toBe('Blackcamels');
    expect(nameFromHost('https://cal.com')).toBe('Cal');
  });
  it('rejects news and directory sites and off-category results', () => {
    const cat = 'online abaya store';
    expect(isLikelyRival({ url: 'https://www.mirror.co.uk/news/x', title: 'Abaya trend' }, cat)).toBe(false);
    expect(isLikelyRival({ url: 'https://www.thecompanycheck.com/c/hurmah', title: 'Hurmah company info' }, cat)).toBe(false);
    expect(isLikelyRival({ url: 'https://randomblog.com', title: 'Our holiday photos' }, cat)).toBe(false);
    expect(isLikelyRival({ url: 'https://blackcamels.com.pk', title: 'Black Camels | Abayas in Pakistan' }, cat)).toBe(true);
    expect(isLikelyRival({ url: 'https://x.com', title: 'anything' }, '')).toBe(false);
  });
});

describe('matchesName: a website lookup never guesses', () => {
  it('accepts the business the user named', () => {
    expect(matchesName('Notion', { url: 'https://www.notion.so' })).toBe(true);
    expect(matchesName('Black Camels', { url: 'https://blackcamels.com.pk/' })).toBe(true);
    expect(matchesName('cal', { url: 'https://cal.com' })).toBe(true);
    expect(matchesName('Hurmah abayas', { url: 'https://hurmah.com' })).toBe(true);
    expect(matchesName('Acme', { url: 'https://getacme.io', title: 'Acme — scheduling' })).toBe(true);
  });
  it('rejects an unrelated site, and a sentence is never a name', () => {
    const sentence = 'I am from Pakistan, I want to start a business on international level selling family art';
    expect(matchesName(sentence, { url: 'https://stripe.com', title: 'Stripe | Financial Infrastructure' })).toBe(false);
    expect(matchesName('Family Portraits', { url: 'https://stripe.com', title: 'Stripe' })).toBe(false);
    expect(matchesName('Notion', { url: 'not a url' })).toBe(false);
  });
});
