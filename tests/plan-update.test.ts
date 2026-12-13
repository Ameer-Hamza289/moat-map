import { describe, it, expect } from 'vitest';
import { actionItemsOf, latestUpdate } from '../app/analyze/action-items';
import { parseUpdate } from '../lib/followup';
import type { Turn } from '../app/analyze/chat';

const turn = (over: Partial<Turn>): Turn => ({ id: 'x', kind: 'followup', text: 'q', steps: [], final: null, error: null, credits: 0, startedAt: 0, elapsedMs: 0, running: false, collapsed: false, ...over });
const strategy = turn({ id: 's', kind: 'strategy', final: { text: '', strategy: { analysis: { ideas: [
  { title: 'Free tier', impact: 5, effort: 2, confidence: 5, score: 12 },
  { title: 'QuickBooks sync', impact: 4, effort: 3, confidence: 4, score: 5 },
] }, plans: [{ idea: 'Free tier', goal: '', phases: [], bottlenecks: [], success_metrics: [], first_week: ['Draft free-tier spec'] }] } } });
const update = { decision: 'Lead with integrations', focus: 'QuickBooks sync', on_hold: ['Free tier'], actions: [{ text: 'Map QuickBooks invoice API', priority: 'High', when: 'Week 1' }] };

describe('plan updates from follow-ups', () => {
  it('parses a valid update and rejects a malformed one', () => {
    expect(parseUpdate(update)?.actions[0].priority).toBe('High');
    expect(parseUpdate({ actions: [] })).toBeUndefined();
    expect(parseUpdate(null)).toBeUndefined();
  });
  it('puts the new tasks first and marks paused ideas as held', () => {
    const items = actionItemsOf([strategy, turn({ id: 'f', startedAt: 5, final: { text: 'x', update } })]);
    expect(items[0]).toMatchObject({ text: 'Map QuickBooks invoice API', kind: 'next', priority: 'High', phase: 'Week 1' });
    expect(items.find((i) => i.text === 'Draft free-tier spec')).toMatchObject({ held: true, priority: 'Low' });
  });
  it('keeps each update in its own order, newest update first', () => {
    const two = { ...update, actions: [{ text: 'Week one task', priority: 'Low', when: 'Week 1' }, { text: 'Week two task', priority: 'High', when: 'Week 2' }] };
    const items = actionItemsOf([turn({ final: { text: '', update } }), turn({ final: { text: '', update: two } })]).map((i) => i.text);
    expect(items.slice(0, 3)).toEqual(['Week one task', 'Week two task', 'Map QuickBooks invoice API']);
  });
  it('uses the newest update', () => {
    const later = { ...update, decision: 'Back to the free tier', on_hold: [] };
    expect(latestUpdate([turn({ final: { text: '', update } }), turn({ final: { text: '', update: later } })])?.decision).toBe('Back to the free tier');
  });
});
