import { describe, expect, it } from 'vitest';
import { attribute, canonicalTheme, complaintPassages, painMatrix, renderPainTable, verifyQuote } from '../lib/voice';

const review = [
  '# Acme Analytics reviews',
  'Navigation · Pricing · Login · Sign up for free',
  'Acme is a web analytics tool founded in 2019 with offices in Berlin and teams in 12 countries worldwide.',
  ...Array.from({ length: 30 }, (_, i) => `Company news item ${i}: we shipped a new dashboard theme and refreshed our brand colors this quarter.`),
  'Cons: the pricing jumped 40% at renewal and support took a week to answer my ticket.',
  'What do you dislike? No funnel reports, so we had to switch to a second tool for conversions.',
].join('\n\n');

describe('complaintPassages', () => {
  it('keeps the complaint paragraphs when the page must be cut', () => {
    const out = complaintPassages(review, 400);
    expect(out.length).toBeLessThanOrEqual(400);
    expect(out).toContain('pricing jumped 40% at renewal');
    expect(out).toContain('No funnel reports');
  });
  it('returns a short page unchanged', () => {
    expect(complaintPassages('Cons: slow.', 400)).toBe('Cons: slow.');
  });
});

describe('verifyQuote', () => {
  it('accepts a verbatim quote despite case, punctuation and curly quotes', () => {
    expect(verifyQuote('The pricing jumped 40% at renewal, and support took a week', review)).toBe(true);
    expect(verifyQuote('pricing jumped 40% at renewal ... switch to a second tool', review)).toBe(true);
  });
  it('rejects paraphrases and too-short quotes', () => {
    expect(verifyQuote('prices went up a lot when we renewed', review)).toBe(false);
    expect(verifyQuote('pricing jumped', review)).toBe(false);
    expect(verifyQuote('', review)).toBe(false);
  });
});

describe('attribute', () => {
  const names = ['Plausible', 'Fathom Analytics', 'Matomo'];
  it('uses the label when it names a known company', () => {
    expect(attribute('fathom analytics', '', '', names)).toBe('Fathom Analytics');
    expect(attribute('Fathom', '', '', names)).toBe('Fathom Analytics');
  });
  it('falls back to the only company named in the quote, then the page title', () => {
    expect(attribute('the tool', 'Matomo is too heavy to self-host', '', names)).toBe('Matomo');
    expect(attribute('', 'too heavy to self-host', 'Plausible review on G2', names)).toBe('Plausible');
  });
  it('drops a complaint it cannot attribute', () => {
    expect(attribute('Google Analytics', 'GA4 is confusing', 'Best analytics tools', names)).toBeNull();
  });
});

describe('themes and the pain matrix', () => {
  it('maps free labels onto the fixed themes', () => {
    expect(canonicalTheme('too expensive')).toBe('pricing');
    expect(canonicalTheme('Slow support replies')).toBe('support');
    expect(canonicalTheme('slow dashboards')).toBe('performance');
    expect(canonicalTheme('support')).toBe('support');
    expect(canonicalTheme('weird vibes')).toBe('other');
  });
  it('counts mentions and severity per company and theme, most painful first', () => {
    const pm = painMatrix([
      { about: 'Matomo', theme: 'pricing', severity: 3, source: 4 },
      { about: 'Matomo', theme: 'too expensive', severity: 3, source: 5 },
      { about: 'Fathom Analytics', theme: 'missing feature', severity: 1, source: 6 },
    ]);
    expect(pm[0]).toMatchObject({ company: 'Matomo', theme: 'pricing', mentions: 2, severity: 6, avgSeverity: 3, sources: [4, 5] });
    const table = renderPainTable(pm, ['Plausible', 'Fathom Analytics', 'Matomo']);
    expect(table).toContain('| Company | pricing | missing feature |');
    expect(table).toContain('| Matomo | 2 ● |  |');
    expect(table).not.toContain('| Plausible |');
  });
});
