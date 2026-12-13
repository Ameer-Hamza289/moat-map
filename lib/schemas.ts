// Typed contracts at the agent boundaries. Every JSON object an LLM returns is validated here
// before the rest of the pipeline sees it. Invalid fields are repaired (the offending item or key is
// dropped and the field falls back to its default), and the outcome is recorded for evaluation.
import { z } from 'zod';
import { recordSpan } from './telemetry';

/** A citation id: accepts 7, "7" or "[7]". */
const citeId = z.preprocess((v) => (typeof v === 'number' ? v : Number(String(v ?? '').match(/\d+/)?.[0])), z.number().int().positive());
const ids = z.array(citeId).default([]);
const text = z.string().default('');
const texts = (max: number) => z.array(z.string().min(1)).max(max).default([]);
const score = z.preprocess((v) => (v == null || v === '' ? undefined : Number(v)), z.number().int().min(1).max(5).default(3));

export const ProfileSchema = z.object({
  name: z.string().min(1).optional(),
  one_liner: text,
  category: text,
  audience: text,
  key_features: texts(10),
  pricing: text,
  differentiators: texts(5),
  /** A personal site (portfolio, blog, résumé) that sells nothing: there are no competitors to research. */
  personal: z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean().default(false)),
});

export const CompetitorExtractSchema = z.object({
  positioning: text,
  key_features: texts(8),
  pricing: text,
  recent_launches: z.array(z.object({ what: z.string().min(1), when: z.string().optional(), source: citeId.optional() })).max(4).default([]),
  strengths: texts(3),
  weaknesses: texts(3),
});

export const ComplaintsSchema = z.object({
  complaints: z.array(z.object({
    about: text, theme: text, detail: z.string().min(1), quote: text,
    severity: z.preprocess((v) => (v == null || v === '' ? undefined : Number(v)), z.number().int().min(1).max(3).default(2)),
    source: citeId,
  })).max(20).default([]),
});

export const AnalysisSchema = z.object({
  summary: text,
  feature_gaps: z.array(z.object({ gap: z.string().min(1), who_has_it: z.array(z.string()).default([]), evidence: ids })).max(8).default([]),
  switching_opportunities: z.array(z.object({ from: text, pain: z.string().min(1), pitch: text, evidence: ids })).max(6).default([]),
  pricing_opportunities: z.array(z.object({ insight: z.string().min(1), evidence: ids })).max(5).default([]),
  ideas: z.array(z.object({
    title: z.string().min(1), description: text, rationale: text, evidence: ids,
    impact: score, effort: score, confidence: score,
  })).max(10).default([]),
});

export const PlansSchema = z.object({
  plans: z.array(z.object({
    idea: z.string().min(1),
    goal: text,
    phases: z.array(z.object({ name: z.string().min(1), duration: text, steps: z.array(z.string()).default([]) })).default([]),
    bottlenecks: z.array(z.object({ bottleneck: z.string().min(1), solution: text })).default([]),
    success_metrics: z.array(z.string()).default([]),
    first_week: z.array(z.string()).default([]),
  })).default([]),
});

export const JudgeSchema = z.object({
  ideas: z.array(z.object({ title: text, specificity: score, grounded: score, actionable: score, novel: score, note: text })).default([]),
  plans: z.array(z.object({ idea: text, feasible: score, bottlenecks_realistic: score, measurable: score, note: text })).default([]),
  overall: score,
  verdict: text,
});

/**
 * Validate raw model output against a schema. On failure, repair: for each issue, delete the offending
 * array item or object key (keys fall back to their defaults), then validate again (up to 5 rounds).
 * Always returns a value of the schema's type: the parsed object, a repaired one, or the schema's defaults.
 */
export function validate<S extends z.ZodType>(name: string, schema: S, raw: unknown): z.infer<S> {
  const first = schema.safeParse(raw);
  if (first.success) {
    recordSpan({ kind: 'schema', name, ok: true, repaired: false, issues: 0 });
    return first.data;
  }
  let value: any = raw && typeof raw === 'object' ? structuredClone(raw) : {};
  let issues = first.error.issues;
  const total = issues.length;
  const tried = new Set<string>();
  for (let round = 0; round < 6; round++) {
    // Delete deepest paths first, and array items from the end, so indexes stay valid.
    const paths = [...new Map(issues.filter((i) => i.path.length).map((i) => [JSON.stringify(i.path), i.path])).values()]
      .sort((a, b) => b.length - a.length || String(b.at(-1)).localeCompare(String(a.at(-1)), undefined, { numeric: true }));
    if (!paths.length) break;
    for (const p of paths) {
      // A required key that is still invalid after deletion: remove the item that holds it instead.
      let q = p as (string | number)[];
      while (tried.has(JSON.stringify(q)) && q.length > 1) q = q.slice(0, -1);
      tried.add(JSON.stringify(q));
      removeAt(value, q);
    }
    const r = schema.safeParse(value);
    if (r.success) {
      recordSpan({ kind: 'schema', name, ok: false, repaired: true, issues: total });
      return r.data;
    }
    issues = r.error.issues;
  }
  recordSpan({ kind: 'schema', name, ok: false, repaired: false, issues: total });
  return schema.parse({});
}

function removeAt(obj: any, p: (string | number)[]) {
  let o = obj;
  for (let i = 0; i < p.length - 1; i++) {
    if (o == null || typeof o !== 'object') return;
    o = o[p[i] as any];
  }
  if (o == null || typeof o !== 'object') return;
  const k = p[p.length - 1];
  if (Array.isArray(o) && typeof k === 'number') o.splice(k, 1);
  else delete o[k as any];
}
