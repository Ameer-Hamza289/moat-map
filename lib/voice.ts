// Voice of the customer: deterministic helpers around the complaint-mining agent.
//   complaintPassages  read the complaint-heavy parts of a page before it is cut to the context budget
//   verifyQuote        a complaint survives only if its verbatim quote is really on the page
//   attribute          a complaint must be about one of the companies in the run
//   painMatrix         company × theme counts with severity, fed to gap analysis and shown in the brief
// Same idea as the cite-or-drop critic (ADR 0005): the model proposes, code checks against the source.

export const THEMES = [
  'pricing', 'performance', 'reliability', 'support', 'missing feature',
  'integrations', 'ease of use', 'onboarding', 'privacy & compliance', 'other',
] as const;
export type Theme = (typeof THEMES)[number];

const THEME_ALIASES: [RegExp, Theme][] = [
  [/pric|cost|expens|billing|plan|subscription|fee|charge/i, 'pricing'],
  [/support|customer service|response time|help desk/i, 'support'],
  [/slow|speed|perform|lag|latenc|load/i, 'performance'],
  [/bug|crash|down|outage|reliab|unstable|broken|error|data loss/i, 'reliability'],
  [/missing|lack|no .*feature|feature request|wish|limited/i, 'missing feature'],
  [/integrat|api|sync|plugin|connect/i, 'integrations'],
  [/ux|ui|usab|ease|confus|complex|learning curve|clunky|interface/i, 'ease of use'],
  [/onboard|setup|set up|install|getting started|migrat/i, 'onboarding'],
  [/privacy|gdpr|complian|security|cookie|consent/i, 'privacy & compliance'],
];

/** Map a model's theme label onto the fixed set, so counts add up across sources and runs. */
export function canonicalTheme(raw: string): Theme {
  const t = (raw ?? '').trim().toLowerCase();
  if ((THEMES as readonly string[]).includes(t)) return t as Theme;
  return THEME_ALIASES.find(([re]) => re.test(t))?.[1] ?? 'other';
}

const SIGNAL = /\b(cons?|dislike[sd]?|downsides?|drawbacks?|complain\w*|frustrat\w*|annoy\w*|disappoint\w*|terrible|awful|worst|hate[sd]?|problem\w*|issues?|bugs?|buggy|crash\w*|slow|expensive|overpriced|pricey|lacks?|lacking|missing|wish|can'?t|cannot|doesn'?t|won'?t|unable|switch\w*|moved away|cancel\w*|refund|support|1\s*star|2\s*stars?|[12]\/5|unfortunately|however|but)\b/gi;

/**
 * Keep the paragraphs of a page most likely to hold complaints, in page order, within `budget` characters.
 * A page that already fits is returned as is. Review pages put "cons" deep in the text; cutting from the top
 * (the old behavior) mostly kept navigation and the vendor's own blurb.
 */
export function complaintPassages(text: string, budget: number): string {
  const t = (text ?? '').trim();
  if (t.length <= budget) return t;
  const paras = t.split(/\n\s*\n|\n(?=[-*•]\s)|\n(?=#+\s)/).map((p) => p.trim()).filter((p) => p.length > 20);
  const scored = paras.map((p, i) => ({ i, p, s: (p.match(SIGNAL)?.length ?? 0) / Math.sqrt(Math.max(p.length, 80) / 80) }));
  const picked = new Set<number>();
  let used = 0;
  for (const x of [...scored].filter((x) => x.s > 0).sort((a, b) => b.s - a.s)) {
    const cost = Math.min(x.p.length, 600) + 2;
    if (used + cost > budget) continue;
    picked.add(x.i);
    used += cost;
  }
  // Fill what's left from the top of the page (titles and context).
  for (const x of scored) {
    if (used >= budget * 0.95) break;
    if (picked.has(x.i)) continue;
    const cost = Math.min(x.p.length, 600) + 2;
    if (used + cost > budget) continue;
    picked.add(x.i);
    used += cost;
  }
  return scored.filter((x) => picked.has(x.i)).map((x) => x.p.slice(0, 600)).join('\n\n');
}

/** Lowercase, unify quotes and dashes, keep letters, digits and spaces. */
export const normText = (s: string) =>
  (s ?? '')
    .toLowerCase()
    .replace(/[‘’‛′`]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * True when the quote is really on the page: the normalized quote (or each part of it split on "..."),
 * at least 4 words long, appears in the normalized page text.
 */
export function verifyQuote(quote: string, page: string): boolean {
  const parts = (quote ?? '').split(/\.{3}|…/).map(normText).filter(Boolean);
  if (!parts.length || parts.join(' ').split(' ').length < 4) return false;
  const hay = normText(page);
  return parts.every((p) => hay.includes(p));
}

/**
 * Which company a complaint is about: the model's label if it matches a known name, else the only company
 * the quote names, else the only company the page title names. Null means it can't be attributed and is dropped.
 */
export function attribute(about: string, quote: string, title: string, names: string[]): string | null {
  const n = (s: string) => normText(s);
  const a = n(about);
  const byLabel = names.find((x) => n(x) === a) ?? names.find((x) => a && (a.includes(n(x)) || n(x).includes(a)));
  if (byLabel) return byLabel;
  const mentioned = (s: string) => names.filter((x) => n(s).includes(n(x)));
  const inQuote = mentioned(quote);
  if (inQuote.length === 1) return inQuote[0];
  const inTitle = mentioned(title);
  return inTitle.length === 1 ? inTitle[0] : null;
}

export type PainCell = { mentions: number; severity: number; sources: number[] };
export type PainMatrix = { company: string; theme: Theme; mentions: number; severity: number; avgSeverity: number; sources: number[] }[];

/** Company × theme: mentions, summed severity (1–3 each) and the sources, sorted by pain (summed severity). */
export function painMatrix(complaints: { about: string; theme: string; severity?: number; source: number }[]): PainMatrix {
  const m = new Map<string, PainCell & { company: string; theme: Theme }>();
  for (const c of complaints) {
    const theme = canonicalTheme(c.theme);
    const k = `${c.about}\u0000${theme}`;
    const cell = m.get(k) ?? { company: c.about, theme, mentions: 0, severity: 0, sources: [] };
    cell.mentions++;
    cell.severity += Math.min(3, Math.max(1, Math.round(c.severity ?? 2)));
    if (!cell.sources.includes(c.source)) cell.sources.push(c.source);
    m.set(k, cell);
  }
  return [...m.values()]
    .map((c) => ({ ...c, avgSeverity: Math.round((c.severity / c.mentions) * 10) / 10 }))
    .sort((a, b) => b.severity - a.severity || b.mentions - a.mentions);
}

/** Markdown table: one row per company, one column per theme that occurs; cells are "mentions (avg severity)". */
export function renderPainTable(pm: PainMatrix, companies: string[]): string {
  if (!pm.length) return '';
  const themes = THEMES.filter((t) => pm.some((c) => c.theme === t));
  const rows = companies
    .filter((co) => pm.some((c) => c.company === co))
    .map((co) => `| ${co} | ${themes.map((t) => {
      const c = pm.find((x) => x.company === co && x.theme === t);
      return c ? `${c.mentions}${c.avgSeverity >= 2.5 ? ' ●' : ''}` : '';
    }).join(' | ')} |`);
  return `| Company | ${themes.join(' | ')} |\n|---|${themes.map(() => '---').join('|')}|\n${rows.join('\n')}\n\n_Mentions per theme; ● = mostly severe (dealbreaker or churn)._`;
}
