import { describe, expect, it } from 'vitest';
import { ndjson, TIME_LIMIT_MESSAGE } from '@/lib/stream';

describe('ndjson time budget', () => {
  it('ends a run that outlives its budget with an error event instead of hanging', async () => {
    async function* slow() { yield { type: 'text' }; await new Promise((r) => setTimeout(r, 1000)); yield { type: 'final' }; }
    const body = await ndjson<any>(slow, (message) => ({ type: 'error', message }), 50).text();
    expect(body.trim().split('\n').map((l) => JSON.parse(l))).toEqual([{ type: 'text' }, { type: 'error', message: TIME_LIMIT_MESSAGE }]);
  });
});
