# Frontend

This is a Next.js 16 (App Router) and React 19 app. All logic lives in one client component, and streaming comes from the API routes. There is no extra state library or UI kit.

## Files

| File | What it does |
| --- | --- |
| `page.tsx` | Server component. Shows the title, the tagline and which LLM does the reasoning. Passes the example inputs from `lib/config.ts`. |
| `ResearchApp.tsx` | The whole UI: mode tabs, input, live step timeline, report view, export, outreach panel. |
| `globals.css` | Plain CSS. No framework. |
| `layout.tsx` | HTML shell. |
| `api/*/route.ts` | The backend endpoints. See the [backend README](../lib/README.md). |

## Screens (modes)

1. **Analyze my startup** (default) posts to `/api/strategy` with `{ startup }`. The result is the strategy brief:
   - changes since the last run
   - your product
   - competitor table
   - complaints
   - feature gaps
   - switching and pricing opportunities
   - ranked ideas table
   - implementation plans with bottleneck → solution tables
   - sources
2. **Research a company** posts to `/api/research` with `{ company }`. It shows a cited prospect report, plus an **outreach panel** on the right that calls `/api/outreach` to write an email from the report.
3. **Compare two** posts to `/api/compare` with `{ a, b }`. It shows tabs for the comparison and each company's own report, and the outreach panel works on the selected company.

Every result has **Download .md** and **Copy** buttons.

## Streaming

The routes return NDJSON, one `AgentEvent` per line:

| Event | Meaning |
| --- | --- |
| `text` | A plan or narration line |
| `thinking` | Model reasoning, hidden behind "Show model reasoning" |
| `tool_call` | A step started. It is shown with a spinner and a friendly label from `TOOL_LABEL`. |
| `tool_result` | The step finished. Shows a summary, the Olostep credits it used and ✓/✗. The credit counter adds these up. |
| `final` | The markdown report, sources, total credits and steps. Strategy runs also carry structured `strategy` data, and compare runs carry `reports`. |
| `error` | Shown in a red box |

`ResearchApp.run()` reads the stream with `fetch` + `ReadableStream.getReader()`, splits it on newlines and passes each event to `handle()`. The **Stop** button aborts the fetch.

Reports are rendered with `react-markdown` + `remark-gfm` (tables), and links open in a new tab.

## Run

```bash
npm run dev     # http://localhost:3000
npm run build && npm start
npx tsc --noEmit
```

Set `OLOSTEP_MOCK=1` to work on the UI without spending credits. Olostep calls then return placeholder data.

## Adding a step label

New backend steps show up automatically under their tool name. To give one a friendly label, add it to `TOOL_LABEL` in `ResearchApp.tsx`.
