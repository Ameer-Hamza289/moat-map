// Critic: a deterministic citation check on the writer's report.
// - Citations to sources that don't exist (e.g. [12] when there are 8) are stripped.
// - Factual bullets with no valid citation are removed (or flagged, if removing them would empty the section).
// - Factual paragraphs with no valid citation stay but are flagged "unverified".
// Headings, tables, "Not found." lines, the Sources list and Outreach angles (opinions) are left alone.

export type Critique = { text: string; summary: string; cited: number; removed: number; flagged: number; badRefs: number };

const CITE = /\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g;
const EXEMPT_SECTIONS = /^(sources|outreach angles)\b/i;

/** Some models (e.g. gpt-oss on Groq) cite with 【5】 or 【5†L1-L4】; turn those into plain [5]. */
export function normalizeCitations(text: string): string {
  return text.replace(/【\s*([A-Za-z]?\s*\d+)[^】]*】/g, (_m, n: string) => `[${n.replace(/\s+/g, '')}]`);
}

export function critique(report: string): Critique {
  report = normalizeCitations(report);
  const lines = report.split('\n');

  // Valid source numbers come from the report's own Sources list.
  const valid = new Set<number>();
  let inSources = false;
  for (const l of lines) {
    if (/^#{1,3}\s/.test(l)) inSources = /^#{1,3}\s*sources\b/i.test(l);
    const m = inSources && l.match(/^\s*(\d+)[.)]\s+\S/);
    if (m) valid.add(Number(m[1]));
  }
  // No Sources list at all: nothing to check against, leave the report alone.
  if (!valid.size) return { text: report, summary: 'No Sources list to check against', cited: 0, removed: 0, flagged: 0, badRefs: 0 };

  let section = '';
  let cited = 0, removed = 0, flagged = 0, badRefs = 0;
  type Row = { line: string; section: string; uncitedBullet?: boolean };
  const rows: Row[] = [];
  const citedIn = new Map<string, number>(); // cited lines per section

  for (const raw of lines) {
    const heading = raw.match(/^#{1,3}\s+(.*)$/);
    if (heading) { section = raw.startsWith('##') ? heading[1].trim() : ''; rows.push({ line: raw, section }); continue; } // '# Title' keeps the summary exempt
    if (!raw.trim() || EXEMPT_SECTIONS.test(section) || raw.trim().startsWith('|')) { rows.push({ line: raw, section }); continue; }

    // Drop citations to sources that don't exist.
    const line = raw.replace(CITE, (_whole, inner: string) => {
      const nums = expand(inner);
      const keep = nums.filter((n) => valid.has(n));
      badRefs += nums.length - keep.length;
      return keep.length ? `[${keep.join('][')}]` : '';
    });
    const hasCite = /\[\d+\]/.test(line);
    const notFound = /not (found|public|disclosed)|no open roles/i.test(line);
    const isLabel = /:\s*\**\s*$/.test(line.trim()) || line.trim().length < 25; // "Products:" style lead-ins, short fragments
    const isBullet = /^\s*([-*•]|\d+[.)])\s+/.test(line);
    const isSummary = !section; // title + one-line summary before the first section

    if (hasCite) { cited++; citedIn.set(section, (citedIn.get(section) ?? 0) + 1); rows.push({ line, section }); }
    else if (notFound || isLabel || isSummary) rows.push({ line, section });
    else if (isBullet) rows.push({ line, section, uncitedBullet: true });
    else { flagged++; rows.push({ line: `${line.trimEnd()} _(unverified)_`, section }); }
  }

  // Uncited bullets are dropped, unless that would leave their section with no cited claim at all;
  // then they stay, flagged, so the reader still sees the section.
  const out: string[] = [];
  for (const r of rows) {
    if (!r.uncitedBullet) { out.push(r.line); continue; }
    if (citedIn.get(r.section)) { removed++; continue; }
    flagged++;
    out.push(`${r.line.trimEnd()} _(unverified)_`);
  }

  const parts = [`${cited} cited claims`];
  if (removed) parts.push(`${removed} uncited bullet${removed > 1 ? 's' : ''} removed`);
  if (flagged) parts.push(`${flagged} flagged unverified`);
  if (badRefs) parts.push(`${badRefs} broken citation${badRefs > 1 ? 's' : ''} fixed`);
  const summary = parts.join(', ');
  return { text: `${out.join('\n').trimEnd()}\n\n_Citation check: ${summary}._`, summary, cited, removed, flagged, badRefs };
}

function expand(inner: string): number[] {
  const nums: number[] = [];
  for (const part of inner.split(',')) {
    const r = part.trim().match(/^(\d+)\s*[–-]\s*(\d+)$/);
    if (r) { for (let n = Number(r[1]); n <= Number(r[2]) && nums.length < 50; n++) nums.push(n); }
    else if (/^\d+$/.test(part.trim())) nums.push(Number(part.trim()));
  }
  return nums;
}
