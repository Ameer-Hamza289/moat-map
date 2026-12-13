import { describe, expect, it } from 'vitest';
import { AnalysisSchema, ComplaintsSchema, PlansSchema, ProfileSchema, validate } from '../lib/schemas';
import { Run } from '../lib/telemetry';

describe('validate', () => {
  it('reads the personal-site flag, defaulting to a business', () => {
    expect(validate('profile', ProfileSchema, { personal: 'true' }).personal).toBe(true);
    expect(validate('profile', ProfileSchema, { personal: 'nope' }).personal).toBe(false);
    expect(validate('profile', ProfileSchema, {}).personal).toBe(false);
  });

  it('passes valid output through and coerces citation ids', () => {
    const v = validate('complaints', ComplaintsSchema, { complaints: [{ about: 'Acme', theme: 'pricing', detail: 'Too expensive', source: '[4]' }] });
    expect(v.complaints[0].source).toBe(4);
  });

  it('drops an invalid array item and keeps the rest', () => {
    const v = validate('complaints', ComplaintsSchema, {
      complaints: [
        { about: 'Acme', theme: 'pricing', detail: 'Too expensive', source: 2 },
        { about: 'Acme', theme: 'support', detail: '', source: 3 }, // empty detail: invalid
        { about: 'Acme', theme: 'bugs', detail: 'Crashes on export', source: 'n/a' }, // no id: invalid
      ],
    });
    expect(v.complaints.map((c) => c.detail)).toEqual(['Too expensive']);
  });

  it('falls back to defaults for bad scalar fields', () => {
    const v = validate('analysis', AnalysisSchema, { summary: 'x', ideas: [{ title: 'Add SSO', impact: 9, effort: 'two', confidence: 4, evidence: [1, '2'] }] });
    expect(v.ideas[0]).toMatchObject({ title: 'Add SSO', impact: 3, effort: 3, confidence: 4, evidence: [1, 2] });
  });

  it('returns schema defaults for garbage', () => {
    expect(validate('plans', PlansSchema, 'not json').plans).toEqual([]);
    expect(validate('plans', PlansSchema, null).plans).toEqual([]);
  });

  it('records validity on the current run', async () => {
    const run = new Run('test', 'x', 100);
    await run.step('gaps', async () => {
      validate('analysis', AnalysisSchema, { summary: 'ok' });
      validate('analysis', AnalysisSchema, { ideas: [{ title: '' }] });
    });
    expect(run.report().schema).toEqual({ checked: 2, valid: 1, repaired: 1 });
  });
});
