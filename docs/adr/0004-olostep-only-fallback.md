# ADR 0004: Olostep-only fallback when no LLM key is set

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Some people who try the project, such as judges or teammates on a fresh clone, have an Olostep key but no LLM key. LLM providers can also have outages.

## Decision

When `getLLM()` returns `null`, either because no key is set or because `LLM_PROVIDER=none`, each LLM step has an Olostep equivalent:

| Step | With an LLM | Olostep only |
| --- | --- | --- |
| Profile, competitor extraction | worker LLM | `scrapes` with `llm_extract` (10 credits) |
| Complaints | worker LLM | thread titles become the complaint evidence |
| Gap analysis, plans | main LLM | `answers` with `json_format` (20 credits each) |
| Company report, outreach email | tool-loop writer | `answers` |

## Consequences

- **The app always runs.** It costs more credits (about 10–60 extra per run) and the output is less detailed.
- **Same contracts.** Both paths go through the same schemas, critic and renderer, so the UI and the evaluation don't change.
