# /analyze: input and live run view, design

Mockup: `docs/superpowers/specs/mockups/analyze-run.html` (Running / Done / Error states).

## Why
Most of a strategy run is a 2–4 minute wait, and today that wait is a flat list of tool names on stock component styling. The page should be easy to use, match the landing theme, and show what the agent really does: the LLM plans and writes, Olostep reads the live web, and work passes back and forth between them.

## Goals
- One input box (AI Elements *Prompt Input* style) with the three modes inside it, example links, and a time + credit estimate line.
- A **relay strip**: You → LLM ⇄ Olostep → Brief. The active side lights up with a dot running along the edge, plus one plain sentence on what is happening now.
- **Strategy mode:** six stages (AI Elements *Plan* + *Task*), each tagged with who does the work (Olostep blue / LLM amber) and a status: waiting, working (shimmer), done, failed. The active stage is open. Each Olostep call is a row (AI Elements *Tool*): endpoint, target, result; clicking it shows input and result.
- **LLM → Olostep failover** (the text event "LLM provider unavailable…") shows as an amber note under its stage.
- **Side meter** (AI Elements *Context* style): a credits ring of used / cap, elapsed time, Olostep calls, LLM calls, sources so far, and the model.
- **When done:** the stages fold into one summary line ("show steps" reopens them) and the existing Brief follows, unchanged.
- **Errors:** one plain block with a left rule that says what happened and what to do, plus Try again.
- **Research and Compare modes:** the same input, relay and side meter. Their agent is a free loop, so the calls show as one flat Tool list instead of stages. *Reasoning* stays for the thinking text. The report drops its card border, compare uses underline tabs, and the outreach panel becomes a plain side column.

## Non-goals
- No backend or event changes. Everything is derived on the client from the existing NDJSON events.
- No React Flow / `@xyflow/react` (the user chose the light strip).
- The Brief is not changed.

## Approaches considered
- **Light strip (chosen):** about 40 lines of SVG/CSS, no new package, and it works on phones.
- **React Flow canvas (AI Elements Canvas/Node/Edge):** a real graph, but it adds a package and is fiddly on mobile for 4 fixed nodes.

## Decided
- **Theme:** the landing palette and fonts, hairlines, no cards.
- **AI Elements:** install as source with `npx ai-elements add` where it helps (prompt-input, tool, task, context, shimmer) and restyle them, as the 6 existing ones are. If a component pulls in heavy dependencies or fights the theme, write the small equivalent in place instead.

## Left to the builder (my calls)
- **Who does what:** a static map from tool name to actor and stage on the client.
  - **Olostep:** find_website, list_site_urls, read_url, find_competitors, news_search, web_search, extract, quick_answer, hiring_signals.
  - **LLM:** profile_product, gap_analysis, plan_implementation, compare, synthesize.
  - **Both:** research_competitor and mine_complaints (Olostep reads, then the LLM extracts).
  - **Code:** critic.
- **Endpoint labels for rows:** maps → `/v1/maps`, read/scrape → `/v1/scrapes`, searches → `/v1/searches`, answers → `/v1/answers`. LLM rows read "LLM · <step>".
- **Live counts:** Olostep calls and LLM calls are counted on the client from tool events. The final `strategy.cost` overrides them when it arrives. The credit cap is parsed from the plan text ("Budget: N credits"). If it's missing, the meter shows the count without a ring.
- **Elapsed time:** a client timer from the moment the run starts.
- **Relay "active" side:** the actor of the most recent tool_call that has no result yet.
- **Reduced motion:** no dot animation or shimmer.
- **Mobile:** the side meter moves above the stages and becomes one compact row.
- **Checks:** unit-test the event → stage/actor/count derivation, and check in the browser with the mocked `/api/strategy` stream (0 credits).
