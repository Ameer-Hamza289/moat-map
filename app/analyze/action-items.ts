// Action items for one chat (one product): gathered from every turn, then exported in formats Notion imports.
// Strategy turns give structured plans; follow-up answers give the list items under a "Next steps"-style heading.
// Pure functions, so the panel and the exports are tested without a browser.
import type { Idea, Plan } from '../../lib/strategy';
import { planFor, rankIdeas } from './brief-data';
import type { Turn } from './chat';
import type { PlanUpdate } from '../../lib/followup';

export type ItemKind = 'week' | 'next' | 'step' | 'blocker' | 'idea';
export type Priority = 'High' | 'Medium' | 'Low';
export type ActionItem = {
  id: string; // stable across reloads: a hash of the text, so a ticked box stays ticked
  text: string;
  kind: ItemKind;
  priority: Priority;
  from: string; // the idea or question it came from
  phase?: string;
  held?: boolean; // its idea was put on hold in a later follow-up
};

/** Display and export order, with the heading each group gets. */
export const GROUPS: { kind: ItemKind; label: string }[] = [
  { kind: 'next', label: 'Recommended next steps' },
  { kind: 'week', label: 'This week' },
  { kind: 'step', label: 'Plan steps' },
  { kind: 'blocker', label: 'Blockers to clear' },
  { kind: 'idea', label: 'Ideas to scope' },
];

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function hash(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Markdown inline markup and citation markers out, so the text reads cleanly in a Notion cell. */
export function plain(s: string) {
  return s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // links and images: keep the label
    .replace(/\[\^?\d+(?:\s*[,–-]\s*\d+)*\]/g, '') // [1], [^2], [1, 3]
    .replace(/(\*\*|__|\*|_|`|~~)(.+?)\1/g, '$2')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();
}

const priorityOf = (rank: number): Priority => (rank === 0 ? 'High' : rank < 3 ? 'Medium' : 'Low');

// A heading (Markdown, bold line, or "Label:") that introduces things to do.
const ACTION_HEAD = /\b(next steps?|action items?|actions?|to-?dos?|action plan|recommend(ed|ations?)?|what to do|first week|this week|checklist|start (here|with)|quick wins?)\b/i;
const HEADING = /^\s*(?:#{1,6}\s+(.+?)\s*#*\s*$|\*\*(.+?)\*\*:?\s*$|__(.+?)__:?\s*$|([A-Z][^.!?]{0,60}):\s*$)/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.+)$/;
const TASK_ITEM = /^\s*[-*+]\s+\[[ xX]\]\s+(.+)$/;

/** List items under "Next steps"-style headings, plus any GFM task item ("- [ ] ..."). */
export function itemsFromMarkdown(md: string): string[] {
  const out: string[] = [];
  let inSection = false;
  for (const line of md.split(/\r?\n/)) {
    const h = line.match(HEADING);
    if (h) {
      inSection = ACTION_HEAD.test(h[1] ?? h[2] ?? h[3] ?? h[4] ?? '');
      continue;
    }
    const task = line.match(TASK_ITEM);
    const li = line.match(LIST_ITEM);
    const text = task?.[1] ?? (inSection ? li?.[2] : undefined);
    if (text) {
      const t = plain(text);
      if (t.length >= 3) out.push(t);
    }
  }
  return out;
}

function fromStrategy(st: { analysis?: { ideas?: Idea[] }; plans?: Plan[] }): Omit<ActionItem, 'id'>[] {
  const ideas = rankIdeas(st.analysis?.ideas ?? []);
  const plans = st.plans ?? [];
  const used = new Set<Plan>();
  const out: Omit<ActionItem, 'id'>[] = [];
  const fromPlan = (plan: Plan, from: string, priority: Priority) => {
    used.add(plan);
    for (const s of plan.first_week ?? []) out.push({ text: plain(s), kind: 'week', priority, from });
    for (const ph of plan.phases ?? []) {
      const phase = [ph.name, ph.duration].filter(Boolean).join(' · ');
      for (const s of ph.steps ?? []) out.push({ text: plain(s), kind: 'step', priority, from, phase });
    }
    for (const b of plan.bottlenecks ?? []) {
      if (b.solution) out.push({ text: plain(b.bottleneck ? `${b.solution} (blocker: ${b.bottleneck})` : b.solution), kind: 'blocker', priority, from });
    }
  };
  ideas.forEach((idea, rank) => {
    const plan = planFor(plans, idea);
    if (plan) fromPlan(plan, plain(idea.title), priorityOf(rank));
    else if (idea.title) out.push({ text: plain(idea.title), kind: 'idea', priority: priorityOf(rank), from: plain(idea.title) });
  });
  for (const plan of plans) if (!used.has(plan) && plan.idea) fromPlan(plan, plain(plan.idea), 'Medium');
  return out;
}

/** Every action item in the chat, de-duplicated, in GROUPS order (then by priority, then by first appearance). */
export function actionItemsOf(turns: Turn[]): ActionItem[] {
  const raw: Omit<ActionItem, 'id'>[] = [];
  for (const t of turns) {
    const f = t.final;
    if (!f) continue;
    if (f.strategy) raw.push(...fromStrategy(f.strategy));
    else if (f.update?.actions?.length) {
      // Newest update first (each later one goes in front), its own tasks in the order given.
      raw.unshift(...f.update.actions.map((a: PlanUpdate['actions'][number]) => ({ text: plain(a.text), kind: 'next' as const, priority: a.priority ?? 'Medium', from: plain(f.update.focus || f.update.decision).slice(0, 120), phase: a.when })));
    } else {
      const from = plain(t.kind === 'compare' ? `${t.text} vs ${t.b}` : t.text).slice(0, 120);
      const texts = [f.text, ...(f.reports ?? []).map((r: { text: string }) => r.text)].filter((x) => typeof x === 'string');
      for (const md of texts) for (const text of itemsFromMarkdown(md)) raw.push({ text, kind: 'next', priority: 'Medium', from });
    }
  }
  const seen = new Set<string>();
  const items: ActionItem[] = [];
  for (const r of raw) {
    const key = norm(r.text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push({ ...r, id: hash(key) });
  }
  // Ideas the latest plan update paused: their items drop to Low and say so.
  const held = new Set((latestUpdate(turns)?.on_hold ?? []).map(norm));
  for (const it of items) if (it.kind !== 'next' && held.has(norm(it.from))) { it.held = true; it.priority = 'Low'; }
  const g = (k: ItemKind) => GROUPS.findIndex((x) => x.kind === k);
  const p = { High: 0, Medium: 1, Low: 2 };
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => g(a.it.kind) - g(b.it.kind) || Number(!!a.it.held) - Number(!!b.it.held) || (a.it.kind === 'next' ? 0 : p[a.it.priority] - p[b.it.priority]) || a.i - b.i)
    .map((x) => x.it);
}

/** The newest follow-up that changed the plan, if any. */
export function latestUpdate(turns: Turn[]): (PlanUpdate & { at: number }) | undefined {
  const t = [...turns].reverse().find((x) => x.final?.update?.decision);
  return t && { ...t.final.update, at: t.startedAt };
}

// ---------- Exports ----------

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * A Markdown page Notion imports as to-do blocks ("- [ ]" / "- [x]"), one heading per group.
 * Notion: Settings > Import > Text & Markdown, or drag the file onto a page.
 */
export function toNotionMarkdown(subject: string, items: ActionItem[], done: Set<string> = new Set(), at = new Date()) {
  const lines = [`# ${plain(subject) || 'Product'}: action items`, '', `Exported from MoatMap on ${day(at)}. ${items.length} items, ${items.filter((i) => done.has(i.id)).length} done.`];
  for (const { kind, label } of GROUPS) {
    const group = items.filter((i) => i.kind === kind);
    if (!group.length) continue;
    lines.push('', `## ${label}`, '');
    for (const i of group) {
      const meta = [i.from, i.phase, `${i.priority} priority`].filter(Boolean).join(' · ');
      lines.push(`- [${done.has(i.id) ? 'x' : ' '}] ${i.text} _(${meta})_`);
    }
  }
  return lines.join('\n') + '\n';
}

// A cell starting with one of these runs as a formula if the CSV is opened in a spreadsheet.
const FORMULA = /^[=+\-@\t\r]/;
const cell = (v = '') => {
  const s = FORMULA.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const CSV_COLUMNS = ['Task', 'Status', 'Priority', 'Type', 'Idea or question', 'Phase', 'Product'] as const;

/** A CSV Notion imports as a database: Status and Priority become select columns you can board by. */
export function toNotionCsv(subject: string, items: ActionItem[], done: Set<string> = new Set()) {
  const label = Object.fromEntries(GROUPS.map((g) => [g.kind, g.label]));
  const rows = items.map((i) => [i.text, done.has(i.id) ? 'Done' : 'Not started', i.priority, label[i.kind], i.from, i.phase ?? '', plain(subject)]);
  return [CSV_COLUMNS as readonly string[], ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** File name for the exports: "acme-com-action-items.md". */
export const exportName = (subject: string, ext: 'md' | 'csv') =>
  `${(subject.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'product').slice(0, 60)}-action-items.${ext}`;
