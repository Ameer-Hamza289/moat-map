import { describe, expect, it } from 'vitest';
import { critique, normalizeCitations } from '../lib/critic';

describe('normalizeCitations', () => {
  it('turns fullwidth model citations into [n]', () => {
    expect(normalizeCitations('Raised $5M【3】 and hired【12†L4-L9】.')).toBe('Raised $5M[3] and hired[12].');
  });
});

describe('critique', () => {
  const report = (body: string) => `# Acme\nAcme builds rockets.\n\n${body}\n\n## Sources\n1. https://acme.com\n2. https://news.com/acme`;

  it('keeps cited bullets and removes uncited ones', () => {
    const r = critique(report('## Products\n- Rocket A [1]\n- Rocket B is the best in the world'));
    expect(r.text).toContain('Rocket A [1]');
    expect(r.text).not.toContain('Rocket B');
    expect(r.removed).toBe(1);
  });

  it('strips citations to sources that do not exist', () => {
    const r = critique(report('## Products\n- Rocket A [1][7]'));
    expect(r.text).toContain('Rocket A [1]');
    expect(r.text).not.toContain('[7]');
    expect(r.badRefs).toBe(1);
  });

  it('flags instead of emptying a section with no cited lines', () => {
    const r = critique(report('## Team\n- The founding team previously built and sold two developer tools companies'));
    expect(r.text).toContain('previously built and sold');
    expect(r.text).toContain('unverified');
    expect(r.flagged).toBeGreaterThan(0);
  });

  it('leaves the one-line summary and the Sources list alone', () => {
    const r = critique(report('## Products\n- Rocket A [2]'));
    expect(r.text).toContain('Acme builds rockets.');
    expect(r.text).toContain('1. https://acme.com');
  });
});
