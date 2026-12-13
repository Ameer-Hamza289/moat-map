import { describe, it, expect } from 'vitest';
import { latestReport, sinceLastVisit, type Turn } from '../app/analyze/chat';

const turn = (over: Partial<Turn>): Turn => ({ id: 'x', kind: 'strategy', text: 'a.com', steps: [], final: null, error: null, credits: 0, startedAt: 0, elapsedMs: 0, running: false, collapsed: false, ...over });
const strategy = { changes: ['New competitor: B'], timemachine: { histories: [{ competitor: 'B', events: [{ at: '2026-01-01T00:00:00Z', what: 'old' }, { at: '2026-06-01T00:00:00Z', what: 'new price' }] }] } };
const report = turn({ id: 'r', startedAt: Date.parse('2026-07-01'), final: { strategy } });

describe('since last visit', () => {
  it('is null on a first visit', () => expect(sinceLastVisit([report], null)).toBeNull());
  it('lists only what came after the last visit', () => {
    const s = sinceLastVisit([report, turn({ kind: 'followup', startedAt: Date.parse('2026-07-02') })], Date.parse('2026-03-01'))!;
    expect(s.turns).toBe(2);
    expect(s.changes).toEqual(['New competitor: B']);
    expect(s.events.map((e) => e.what)).toEqual(['new price']);
  });
  it('drops report changes the user already saw', () => expect(sinceLastVisit([report], Date.parse('2026-08-01'))!.changes).toEqual([]));
  it('picks the newest finished report', () => expect(latestReport([report, turn({ id: 'f', kind: 'followup', final: { text: 'x' } })])?.id).toBe('r'));
});
