# ADR 0002: Provider-neutral LLM adapter with main, worker and judge tiers

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

- **Providers:** we build on Groq's free tier but want to switch to Claude or any OpenAI-compatible API without touching agent code.
- **Rate limits:** Groq's free tier limits each model to about 8,000 tokens per minute. That limit applies per model, not per account.
- **Workload:** most LLM calls are small extraction jobs, and only two steps need deep reasoning.

## Decision

`lib/llm.ts` exposes one `chat()` interface. It takes a system prompt, messages, optional tools and an optional JSON mode, and returns `ChatResponse`. There are two implementations:
- Claude, through the Anthropic SDK, with adaptive thinking and a server-side refusal fallback.
- OpenAI-compatible, covering Groq and OpenAI.

`getLLM(tier, slot)` selects a model by role:

| Tier | Groq | Claude |
| --- | --- | --- |
| `main` (gap analysis, plans, report writing) | `openai/gpt-oss-120b` | `claude-opus-5-5` |
| `worker` (extraction; rotated by slot) | `openai/gpt-oss-20b`, `qwen/qwen3.8-27b` | `claude-haiku-5-5` |
| `judge` (eval only) | last worker model, a different family from the writer | configurable |

The provider is chosen with `LLM_PROVIDER`, or automatically from the first real key found. Models can be overridden with `LLM_MODEL`, `LLM_WORKER_MODELS` and `LLM_JUDGE_MODEL`.

## Consequences

- **Parallel extraction on the free tier:** competitor extraction runs in parallel across models, so their per-minute budgets add up.
- **Cheaper runs:** small models do most of the token volume. In measured runs, about 70% of input tokens go to worker models.
- **One place for provider quirks:**
  - `<think>` tags are stripped.
  - Fullwidth 【n】 citations are normalized.
  - Groq's `json_validate_failed` gets a plain-mode retry.
  - Token usage is recorded for both providers.
