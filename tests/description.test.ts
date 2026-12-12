// Description route end to end: mock Olostep, no LLM. The site stage must not run and nothing is tracked.
import { mkdtempSync, readdirSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';

describe('runStrategy with description: true', () => {
  it('skips the site scrape, profiles from the text and still writes a full brief', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'desc-'));
    vi.resetModules();
    vi.stubEnv('OLOSTEP_MOCK', '1');
    vi.stubEnv('LLM_PROVIDER', 'none');
    vi.stubEnv('STRATEGY_DATA_DIR', dir);
    vi.stubEnv('RUNS_DIR', dir);
    const { runStrategy } = await import('../lib/strategy');

    const events: any[] = [];
    for await (const e of runStrategy('a scheduling tool for dental clinics in Lahore', { description: true })) events.push(e);
    const names = events.filter((e) => e.type === 'tool_call').map((e) => e.name);
    expect(names).not.toContain('find_website');
    expect(names).not.toContain('list_site_urls');
    expect(names).not.toContain('read_url');
    expect(names).toEqual(expect.arrayContaining(['profile_from_description', 'find_competitors', 'research_competitor', 'mine_complaints', 'gap_analysis', 'plan_implementation']));
    expect(events.some((e) => e.type === 'error')).toBe(false);

    const final = events.at(-1);
    expect(final.type).toBe('final');
    expect(final.strategy.profile.category).toBe('scheduling tool');
    expect(final.text).toContain('no website given');
    // No domain to key on, so no snapshot file is written.
    expect(readdirSync(dir).filter((f) => !f.startsWith('strategy-'))).toEqual([]);
  });

  it('a resumed description run stays in description mode', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'desc-resume-'));
    vi.resetModules();
    vi.stubEnv('OLOSTEP_MOCK', '1');
    vi.stubEnv('LLM_PROVIDER', 'none');
    vi.stubEnv('STRATEGY_DATA_DIR', dir);
    vi.stubEnv('RUNS_DIR', dir);
    const { runStrategy } = await import('../lib/strategy');

    let runId = '';
    for await (const e of runStrategy('an inventory app for small restaurants', { description: true, faultAt: 'competitors' }) as AsyncGenerator<any>) if (e.type === 'run') runId = e.runId;
    const again: any[] = [];
    for await (const e of runStrategy('', { resume: runId })) again.push(e);
    const names = again.filter((e) => e.type === 'tool_call').map((e) => e.name);
    expect(names).not.toContain('find_website');
    expect(names).not.toContain('profile_from_description'); // reused from the checkpoint
    expect(again.at(-1).type).toBe('final');
  });

  it('a resume of a resume that was cut short still knows it is a description, and never looks up a website', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'desc-chain-'));
    vi.resetModules();
    vi.stubEnv('OLOSTEP_MOCK', '1');
    vi.stubEnv('LLM_PROVIDER', 'none');
    vi.stubEnv('STRATEGY_DATA_DIR', dir);
    vi.stubEnv('RUNS_DIR', dir);
    const { runStrategy } = await import('../lib/strategy');
    const text = 'I sell custom family portraits from Lahore to clients abroad';
    const idOf = async (gen: AsyncGenerator<any>) => { let id = ''; for await (const e of gen) if (e.type === 'run') id = e.runId; return id; };

    const a = await idOf(runStrategy(text, { description: true, faultAt: 'competitors' }) as AsyncGenerator<any>);
    // The resumed attempt stops again before finishing a stage: its own id must still be resumable.
    const b = await idOf(runStrategy(text, { resume: a, faultAt: 'competitors' }) as AsyncGenerator<any>);
    const third: any[] = [];
    for await (const e of runStrategy(text, { resume: b })) third.push(e);
    const names = third.filter((e) => e.type === 'tool_call').map((e) => e.name);
    expect(names).not.toContain('find_website');
    expect(names).not.toContain('profile_from_description');
    expect(third.at(-1).type).toBe('final');

    // No checkpoint at all (unknown id): starting over still treats a sentence as a description.
    const fresh: any[] = [];
    for await (const e of runStrategy(text, { resume: 'no-such-run' })) fresh.push(e);
    const freshNames = fresh.filter((e) => e.type === 'tool_call').map((e) => e.name);
    expect(freshNames).toContain('profile_from_description');
    expect(freshNames).not.toContain('find_website');
    vi.unstubAllEnvs();
  });
});

describe('profileFromDescription without an LLM', () => {
  it('uses the text as the one-liner and its head as the category', async () => {
    const { profileFromDescription } = await import('../lib/strategy');
    const p = await profileFromDescription(null, 'We sell handmade abayas online in Lahore');
    expect(p).toMatchObject({ one_liner: 'We sell handmade abayas online in Lahore', category: 'handmade abayas online', sources: [] });
  });
});
