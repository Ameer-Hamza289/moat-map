// Agent tools: JSON-schema definitions Claude sees + executors that call Olostep.
// Add a problem-specific tool tomorrow by appending to TOOLS and EXECUTORS.
import type Anthropic from '@anthropic-ai/sdk';
import { searchWeb, readUrl, extractFromUrl, mapSite, quickAnswer } from './olostep';

export type ToolOutput = { summary: string; content: string; credits: number; sources: string[] };

export const TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: 'web_search',
    description:
      'Search the live web and get the top results with their page content (markdown) in one call. Default first move for finding sources. Costs ~20 Olostep credits, so prefer one well-phrased query over many.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Natural-language search query' },
        limit: { type: 'integer', minimum: 1, maximum: 10, description: 'Number of results (default 5)' },
        include_domains: { type: 'array', items: { type: 'string' }, description: 'Optional bare hosts to restrict to, e.g. ["techcrunch.com"]' },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_url',
    description: 'Read one known web page in full as markdown. Cheap (1 credit). Use after search or map when you need the whole page.',
    input_schema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Absolute URL' } },
      required: ['url'],
    },
  },
  {
    name: 'extract',
    description:
      'Pull typed fields from one page with an LLM extractor (10 credits). Use when you need structured values (prices, contacts, specs). Pass a JSON schema of the fields you want.',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        schema: { type: 'object', description: 'JSON schema of the fields to extract, e.g. {"type":"object","properties":{"price":{"type":"string"}}}' },
        prompt: { type: 'string', description: 'Optional extra instruction for the extractor' },
      },
      required: ['url', 'schema'],
    },
  },
  {
    name: 'list_site_urls',
    description: "List the URLs on one website ranked by relevance to a query (1 credit). Use to find a site's pricing, careers, docs or blog pages before reading them.",
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Site root, e.g. https://notion.so' },
        query: { type: 'string', description: 'What pages you are looking for, e.g. "pricing plans"' },
      },
      required: ['url'],
    },
  },
  {
    name: 'quick_answer',
    description:
      'Get a short web-grounded answer with sources for ONE factual question (20 credits, the most expensive tool). Use for single facts, not inside loops.',
    input_schema: {
      type: 'object',
      properties: { question: { type: 'string' } },
      required: ['question'],
    },
  },
];

const str = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`"${name}" must be a non-empty string`);
  return v;
};

export async function runTool(name: string, input: Record<string, any>): Promise<ToolOutput> {
  switch (name) {
    case 'web_search': {
      const q = str(input.query, 'query');
      const { hits, credits } = await searchWeb(q, { limit: input.limit ?? 5, includeDomains: input.include_domains });
      const content = hits
        .map((h, i) => `### [${i + 1}] ${h.title ?? h.url}\nURL: ${h.url}\n${h.description ?? ''}\n\n${h.content ?? ''}`)
        .join('\n\n---\n\n');
      return { summary: `Found ${hits.length} results for "${q}"`, content: content || 'No results.', credits, sources: hits.map((h) => h.url) };
    }
    case 'read_url': {
      const url = str(input.url, 'url');
      const r = await readUrl(url);
      return { summary: `Read ${url} (${r.markdown.length} chars)`, content: r.markdown || '(empty page)', credits: r.credits, sources: [url] };
    }
    case 'extract': {
      const url = str(input.url, 'url');
      const r = await extractFromUrl(url, input.schema ?? {}, input.prompt);
      return { summary: `Extracted fields from ${url}`, content: JSON.stringify(r.data, null, 2), credits: r.credits, sources: [url] };
    }
    case 'list_site_urls': {
      const url = str(input.url, 'url');
      const r = await mapSite(url, input.query);
      return { summary: `Mapped ${r.urls.length} URLs on ${url}`, content: r.urls.join('\n') || 'No URLs found.', credits: r.credits, sources: [url] };
    }
    case 'quick_answer': {
      const q = str(input.question, 'question');
      const r = await quickAnswer(q);
      const srcs: string[] = (r.sources as any[]).map((s) => (typeof s === 'string' ? s : s?.url)).filter(Boolean);
      return {
        summary: `Answered: ${q}`,
        content: `${typeof r.answer === 'string' ? r.answer : JSON.stringify(r.answer)}\n\nSources:\n${srcs.join('\n')}`,
        credits: r.credits,
        sources: srcs,
      };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
