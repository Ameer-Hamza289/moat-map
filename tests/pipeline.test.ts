// End-to-end run of the strategy agent with fake Olostep data and no LLM: checks the orchestration,
// events, critic, snapshot and cost ledger without spending credits.
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';

describe('runStrategy (mock Olostep, no LLM)', () => {
  it('streams every step and ends with a cited brief, a snapshot and a cost report', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'strategy-'));
    vi.resetModules();
    vi.stubEnv('OLOSTEP_MOCK', '1');
    vi.stubEnv('LLM_PROVIDER', 'none');
    vi.stubEnv('STRATEGY_DATA_DIR', dir);
    vi.stubEnv('RUNS_DIR', dir);
    const { runStrategy } = await import('../lib/strategy');

    const events: any[] = [];
    for await (const e of runStrategy('https://me.example')) events.push(e);
    const names = events.filter((e) => e.type === 'tool_call').map((e) => e.name);
    expect(names).toEqual(expect.arrayContaining(['list_site_urls', 'read_url', 'profile_product', 'find_competitors', 'research_competitor', 'mine_complaints', 'gap_analysis', 'plan_implementation']));
    expect(events.some((e) => e.type === 'error')).toBe(false);

    const final = events.at(-1);
    expect(final.type).toBe('final');
    expect(final.text).toContain('# Strategy brief');
    expect(final.text).toContain('## Ranked enhancement ideas');
    expect(final.text).toContain('## Run cost');
    expect(final.strategy.quality.kept).toBeGreaterThan(0);
    expect(final.strategy.cost.credits).toBe(0);
    expect(final.strategy.trace).toContain(dir);

    // A second run tracks the same competitors and shows the changes section.
    const again: any[] = [];
    for await (const e of runStrategy('https://me.example')) again.push(e);
    expect(again.at(-1).text).toContain('## Changes since last run');
    vi.unstubAllEnvs();
  });
});
