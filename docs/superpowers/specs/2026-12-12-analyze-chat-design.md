# /analyze as a chat, design

## Why
The user wants /analyze to feel like a conversation, not a one-time search. You ask for an analysis, then keep asking follow-ups. Each follow-up goes back to the live web, and the answer is cited.

## Decided (by the user)
- Follow-ups **research more**: each one runs the existing general research agent (`POST /api/agent { goal }`). That agent runs the LLM with web tools and streams the same NDJSON events. It costs a few credits and takes 20–60 s.
- No vendor names anywhere ("Olostep", "LLM", "Groq", `/v1/…`). No relay strip, no example links. Keep the tone calm and professional.

## Shape
```
[ heading + one-line lead ]                    (only before the first message)

  You ─────────────────────────────── cal.com · Analyze my startup
  Agent  ✓ Done · 6 stages · 41 web calls · 118 credits · 2m 41s   Show steps
         [ Strategy brief … ]                  (existing Brief, unchanged)

  You ─────────────────────────────── How does Calendly price enterprise?
  Agent  ● Reading calendly.com/pricing…       (status line + steps, as today)
         [ Markdown answer with Sources list ]

 ┌──────────────────────────────────────────────────────────────┐
 │ Ask a follow-up about cal.com…                         [Send]│  docked at the bottom
 └──────────────────────────────────────────────────────────────┘
   New analysis
```

- **Thread:** a list of turns kept in client state. Each turn has the user's text, the mode, and the agent's result: steps, final, error, credits, timing. Earlier turns stay visible. Only the newest turn runs.
- **First message:** the composer shows the three mode pills as it does today. Sending it starts the turn using that mode's endpoint (`/api/strategy`, `/api/research` or `/api/compare`).
- **After the first turn finishes:**
  - The composer docks at the bottom (sticky) and shows "Ask a follow-up about <company>…". The mode pills are hidden.
  - Sending posts `/api/agent` with a goal made of the question plus a context block built from the earlier turns. The block holds the company and website, the summary, the competitors with their pricing, the top idea titles, and the last 2 follow-up answers, trimmed. The whole goal is capped at 4000 chars, which is the route's limit.
- **"New analysis"** clears the thread and brings the mode pills back.
- **Turn rendering:**
  - The user's line is plain: right-aligned muted text, no bubble cards.
  - The agent turn reuses RunView without the side meter, as a status line, stages or a flat call list, and the folded done line.
  - The result is the Brief for a strategy turn. For research, compare and follow-up turns it's the Markdown report plus Sources.
- **Per-turn credits** show in that turn's done line. The thread header shows the session total.
- **Stop** aborts only the running turn. **Try again** on a failed turn replays that turn.
- **Outreach panel:** shown only when the latest finished turn is a research or compare report, as today.
- **Scroll:** new turns scroll into view. Smooth scrolling is off under reduced motion.

## Non-goals
- Saving threads between visits.
- Changing the agent backend, apart from the goal text the client builds.

## Left to the builder (my calls)
- **Context block format:** short labelled lines. Tested as a pure function: given a strategy final plus earlier Q&A, it returns ≤ 4000 chars and keeps the question whole.
- **Follow-up composer:** Enter sends, Shift+Enter adds a new line, and it auto-grows up to 6 lines.
