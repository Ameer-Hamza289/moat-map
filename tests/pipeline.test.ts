// End-to-end run of the strategy agent with fake Olostep data and no LLM: checks the orchestration,
// events, critic, snapshot and cost ledger without spending credits.
import { existsSync, mkdtempSync, readdirSync } from 'fs';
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
    // Time machine: archived versions read (mock), a timeline built, forecasts skipped without an LLM.
    expect(names).toContain('site_history');
    expect(final.text).toContain('## Competitor time machine');
    expect(final.strategy.timemachine.histories[0].pages.length).toBeGreaterThan(0);
    expect(final.strategy.timemachine.histories[0].events.length).toBeGreaterThan(0);
    expect(final.strategy.quality.kept).toBeGreaterThan(0);
    expect(final.strategy.cost.credits).toBe(0);
    expect(final.strategy.trace).toContain(dir);

    // A second run tracks the same competitors and shows the changes section.
    const again: any[] = [];
    for await (const e of runStrategy('https://me.example')) again.push(e);
    expect(again.at(-1).text).toContain('## Changes since last run');
    vi.unstubAllEnvs();
  });

  it('saves progress when a stage crashes and resumes without redoing finished stages', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'strategy-'));
    vi.resetModules();
    vi.stubEnv('OLOSTEP_MOCK', '1');
    vi.stubEnv('LLM_PROVIDER', 'none');
    vi.stubEnv('STRATEGY_DATA_DIR', dir);
    vi.stubEnv('RUNS_DIR', dir);
    const { runStrategy } = await import('../lib/strategy');

    const first: any[] = [];
    for await (const e of runStrategy('https://me.example', { faultAt: 'gaps', track: false })) first.push(e);
    const err = first.at(-1);
    expect(err.type).toBe('error');
    expect(err.message).toContain('completed: site, profile, discover, competitors, complaints');
    expect(existsSync(path.join(dir, `${err.runId}.checkpoint.json`))).toBe(true);
    expect(readdirSync(dir).some((f) => f === `${err.runId}.json`)).toBe(true); // trace kept on failure

    const second: any[] = [];
    for await (const e of runStrategy('', { resume: err.runId, track: false })) second.push(e);
    const calls = second.filter((e) => e.type === 'tool_call').map((e) => e.name);
    expect(calls).not.toContain('find_competitors');
    expect(calls).not.toContain('research_competitor');
    expect(calls).toContain('gap_analysis');
    expect(second.at(-1).type).toBe('final');
    expect(second.at(-1).strategy.quality.resumedFrom).toBe(err.runId);
    vi.unstubAllEnvs();
  });

  it('pauses for the user to review competitors, then researches the confirmed list', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'strategy-'));
    vi.resetModules();
    vi.stubEnv('OLOSTEP_MOCK', '1');
    vi.stubEnv('LLM_PROVIDER', 'none');
    vi.stubEnv('STRATEGY_DATA_DIR', dir);
    vi.stubEnv('RUNS_DIR', dir);
    const { runStrategy } = await import('../lib/strategy');

    const first: any[] = [];
    for await (const e of runStrategy('https://me.example', { review: true, track: false })) first.push(e);
    const paused = first.at(-1);
    expect(paused.type).toBe('competitors');
    expect(paused.list.length).toBeGreaterThan(0);
    expect(first.some((e) => e.name === 'research_competitor')).toBe(false); // nothing spent on them yet

    const second: any[] = [];
    const mine = [{ name: 'Rival One', website: 'rival-one.example' }, { name: 'Rival Two', website: 'https://rival-two.example' }];
    for await (const e of runStrategy('', { resume: paused.runId, competitors: mine, track: false })) second.push(e);
    const calls = second.filter((e) => e.type === 'tool_call');
    expect(calls.some((e) => e.name === 'find_competitors')).toBe(false);
    expect(calls.filter((e) => e.name === 'research_competitor').map((e) => e.input.url)).toEqual(['https://rival-one.example', 'https://rival-two.example']);
    expect(second.at(-1).type).toBe('final');
    vi.unstubAllEnvs();
  });

  it('runs LLM stages on Olostep when every LLM provider is down', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'strategy-'));
    vi.resetModules();
    vi.stubEnv('OLOSTEP_MOCK', '1');
    vi.stubEnv('LLM_PROVIDER', 'groq');
    vi.stubEnv('GROQ_API_KEY', 'gsk_test_key_long_enough_123');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('LLM_TRIES', '1');
    vi.stubEnv('STRATEGY_DATA_DIR', dir);
    vi.stubEnv('RUNS_DIR', dir);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    const { runStrategy } = await import('../lib/strategy');

    const events: any[] = [];
    for await (const e of runStrategy('https://me.example', { track: false })) events.push(e);
    const final = events.at(-1);
    expect(final.type).toBe('final');
    expect(final.strategy.quality.degraded).toEqual(expect.arrayContaining(['profile', 'gap analysis', 'plans']));
    expect(events.some((e) => e.type === 'text' && /LLM provider unavailable/.test(e.text))).toBe(true);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});
