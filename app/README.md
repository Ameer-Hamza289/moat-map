# Frontend

A Next.js 16 (App Router) and React 19 app, styled with Tailwind CSS 4 and shadcn/ui components (`components/ui`, `components/ai-elements`). Agent work streams from the API routes as NDJSON; the UI never calls Olostep or an LLM itself.

## Routes and files

| Path | What it is |
| --- | --- |
| `(site)/` | Landing page (`/`): hero, workflow, sections, and a URL field that starts a run |
| `login/` | Google sign-in |
| `analyze/[[...chat]]/page.tsx` | The app. `/analyze` starts a new chat, `/analyze/<id>` reopens a saved one (owner only) |
| `ResearchApp.tsx` | Client state for one chat: sends turns, reads the stream, saves the chat, outreach, copy and download |
| `analyze/Thread.tsx` | Renders the turns of a chat: live steps (`RunView`), the brief, follow-up answers |
| `analyze/Brief.tsx` | The strategy brief, including the competitor time machine timeline |
| `analyze/ActionItems.tsx`, `action-items.ts` | The Action items panel and its Notion exports (below) |
| `analyze/AppSidebar.tsx` | Saved chats, today's credits left (`/api/usage`), settings, feedback |
| `analyze/FeedbackDialog.tsx` | Feedback with an optional 1 to 5 star rating (`/api/feedback`) |
| `admin/` | Admin dashboard (`/admin`, separate email and password sign-in): overview, runs with per-step traces, chats, users, usage, feedback, audit log, system check |
| `privacy/` | Privacy page |
| `api/*/route.ts` | Backend endpoints. See the [backend README](../lib/README.md) |

## A chat

The first message of a chat goes to `/api/strategy`; the server's input router decides whether it is a URL, a company name, a description, or small talk. Every later message is a follow-up: it is answered from the brief when it can be, and goes to web research only when it needs fresh facts. Chats are saved per user in MongoDB.

The brief shows changes since the last run, your product, competitors, the time machine timeline, voice of the customer with the pain matrix, gaps, ranked ideas, implementation plans with bottleneck → solution tables, run cost and sources. Every result can be copied as Markdown or downloaded as `.md`.

## Action items

The panel above the conversation gathers, from every turn of the chat: the plans' first-week tasks, recommended next steps from follow-up answers, plan steps, blockers to clear, and ideas to scope. Each item has a priority and the idea or question it came from. Items are de-duplicated, ticks are kept in this browser per chat, and the list exports as:

- **`.md`**: a Notion page with to-do checkboxes (Notion: *Import → Markdown*)
- **`.csv`**: a Notion database with Task, Status, Priority, Type, Idea or question, Phase and Product columns (Notion: *Import → CSV*)

Extraction and both exports are pure functions in `action-items.ts`, tested in `tests/action-items.test.ts`.

## Streaming

The routes return NDJSON, one `AgentEvent` per line:

| Event | Meaning |
| --- | --- |
| `route` | What the input router decided |
| `run` | The run id, used to resume a stopped run |
| `text` | A plan or narration line |
| `thinking` | Model reasoning, collapsed by default |
| `tool_call` | A step started, shown with a label and a spinner |
| `tool_result` | The step finished: a summary, its Olostep credits and ✓/✗ |
| `final` | The report, sources, total credits and steps; strategy runs also carry structured `strategy` data |
| `error` | Shown inline; resumable errors offer a retry that continues the run |

`ResearchApp` reads the stream with `fetch` and `ReadableStream.getReader()`, splits it on newlines and patches the current turn. **Stop** aborts the fetch, which also stops spending on the server.

## Run

```bash
npm run dev     # http://localhost:3000
npm run build && npm start
npm run typecheck
```

Set `OLOSTEP_MOCK=1` to work on the UI without spending credits.
