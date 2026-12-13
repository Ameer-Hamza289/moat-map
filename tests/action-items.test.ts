import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import fixture from './fixtures/strategy-final.json';
import { actionItemsOf, exportName, itemsFromMarkdown, plain, toNotionCsv, toNotionMarkdown } from '../app/analyze/action-items';
import ActionItems from '../app/analyze/ActionItems';
import type { Turn } from '../app/analyze/chat';

const turn = (o: Partial<Turn>): Turn => ({
  id: Math.random().toString(36).slice(2), kind: 'strategy', text: 'acme.com', steps: [], final: null, error: null,
  credits: 0, startedAt: 0, elapsedMs: 0, running: false, collapsed: true, ...o,
});
const strategy = turn({ final: fixture });
const followup = (text: string, q = 'What should we do first?') => turn({ kind: 'followup', text: q, final: { text, sources: [] } });

describe('plain', () => {
  it('drops markdown markup and citation markers', () => {
    expect(plain('**Ship** the [pricing page](https://x.com) now [1][^2] `today` .')).toBe('Ship the pricing page now today.');
  });
});

describe('itemsFromMarkdown', () => {
  it('takes list items under next-step style headings only', () => {
    const md = [
      '## Why this matters', '- not an action', '',
      '### Next steps', '1. **Email** the beta list [3]', '2) Draft two price options', '',
      '## Sources', '- https://g2.com/x', '',
      '**Recommendations:**', '* Add an import wizard',
      'Action items:', '- Book five customer calls',
    ].join('\n');
    expect(itemsFromMarkdown(md)).toEqual(['Email the beta list', 'Draft two price options', 'Add an import wizard', 'Book five customer calls']);
  });
  it('keeps GFM task items wherever they are', () => {
    expect(itemsFromMarkdown('# Answer\n- [ ] Ship it\n- [x] Already done\n- plain bullet')).toEqual(['Ship it', 'Already done']);
  });
  it('returns nothing for prose', () => {
    expect(itemsFromMarkdown('Just a paragraph.\n\nAnother one.')).toEqual([]);
  });
});

describe('actionItemsOf', () => {
  it('turns the strategy plans into this-week, step, blocker and idea items, top idea first', () => {
    const items = actionItemsOf([strategy]);
    const kinds = new Set(items.map((i) => i.kind));
    expect(kinds).toEqual(new Set(['week', 'step', 'blocker', 'idea']));
    expect(items[0].kind).toBe('week');
    const seat = items.find((i) => i.text === 'Export seat counts per team')!;
    expect(seat).toMatchObject({ kind: 'week', from: 'Publish a flat team price' });
    expect(items.find((i) => i.text.startsWith('Cap the flat price'))?.text).toBe('Cap the flat price at 10 seats (blocker: Revenue loss on large teams)');
    expect(items.find((i) => i.text === 'Pull seat distribution of current teams')?.phase).toBe('Model the price · 1 week');
    // the top-ranked idea's items are High priority and lead their group
    const top = [...fixture.strategy.analysis.ideas].sort((a, b) => b.score - a.score)[0].title;
    expect(items.filter((i) => i.from === top).every((i) => i.priority === 'High')).toBe(true);
  });

  it('adds follow-up next steps, de-duplicated, and skips unfinished turns', () => {
    const items = actionItemsOf([
      strategy,
      followup('## Next steps\n- Book five customer calls\n- **Export seat counts per team**'),
      followup('### Action items\n- book five customer calls!'),
      turn({ kind: 'followup', text: 'running', running: true }),
    ]);
    const next = items.filter((i) => i.kind === 'next');
    expect(next.map((i) => i.text)).toEqual(['Book five customer calls']);
    expect(next[0].from).toBe('What should we do first?');
    expect(items.filter((i) => i.text === 'Export seat counts per team')).toHaveLength(1);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  it('gives the same id to the same text across calls (ticks survive a reload)', () => {
    expect(actionItemsOf([strategy]).map((i) => i.id)).toEqual(actionItemsOf([strategy]).map((i) => i.id));
  });

  it('is empty for a chat with no results', () => {
    expect(actionItemsOf([])).toEqual([]);
    expect(actionItemsOf([turn({ error: 'boom' })])).toEqual([]);
  });
});

describe('exports', () => {
  const items = actionItemsOf([strategy, followup('## Next steps\n- Book five customer calls')]);
  const done = new Set([items[0].id]);

  it('Markdown page: Notion to-dos grouped under headings, done ones ticked', () => {
    const md = toNotionMarkdown('Acme', items, done, new Date('2026-12-13T00:00:00Z'));
    expect(md.startsWith('# Acme: action items\n\nExported from MoatMap on 2026-12-13.')).toBe(true);
    expect(md).toContain('## This week');
    expect(md).toContain('## Recommended next steps');
    expect(md).toContain(`- [x] ${items[0].text}`);
    expect(md).toMatch(/- \[ \] Book five customer calls _\(What should we do first\? · Medium priority\)_/);
    expect(md.match(/^- \[[ x]\] /gm)).toHaveLength(items.length);
  });

  it('CSV database: header, one row per item, Status from ticks, quoted cells', () => {
    const csv = toNotionCsv('Acme, Inc.', items, done);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe('Task,Status,Priority,Type,Idea or question,Phase,Product');
    expect(lines).toHaveLength(items.length + 1);
    expect(lines[1]).toContain(',Done,');
    expect(lines[2]).toContain(',Not started,');
    expect(lines[1].endsWith(',"Acme, Inc."')).toBe(true);
  });

  it('CSV escapes quotes and neutralises spreadsheet formulas', () => {
    const csv = toNotionCsv('x', [{ id: '1', text: '=HYPERLINK("http://evil")', kind: 'next', priority: 'Low', from: 'say "hi"' }]);
    expect(csv.split('\r\n')[1]).toBe(`"'=HYPERLINK(""http://evil"")",Not started,Low,Recommended next steps,"say ""hi""",,x`);
  });

  it('file names are safe slugs', () => {
    expect(exportName('https://www.Acme.com/', 'md')).toBe('www-acme-com-action-items.md');
    expect(exportName('', 'csv')).toBe('product-action-items.csv');
  });
});

describe('ActionItems panel', () => {
  it('renders the count and both export buttons, collapsed by default', () => {
    const html = renderToString(createElement(ActionItems, { turns: [strategy], subject: 'Acme' }));
    const n = actionItemsOf([strategy]).length;
    expect(html).toContain('Action items');
    expect(html).toContain(`0/${n} done`);
    expect(html).toContain('Page (.md)');
    expect(html).toContain('Database (.csv)');
    expect(html).not.toContain('type="checkbox"');
  });
  it('lists the items when open', () => {
    const html = renderToString(createElement(ActionItems, { turns: [strategy], subject: 'Acme', defaultOpen: true }));
    expect(html).toContain('This week');
    expect(html).toContain('Export seat counts per team');
    expect(html).toContain('type="checkbox"');
  });
  it('renders nothing when the chat has no action items', () => {
    expect(renderToString(createElement(ActionItems, { turns: [followup('No lists here.')], subject: 'Acme' }))).toBe('');
  });
});
