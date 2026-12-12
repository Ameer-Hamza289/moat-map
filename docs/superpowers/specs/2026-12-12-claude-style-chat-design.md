# /analyze as a Claude-style chat — short design

Approved in chat on 2026-12-12 ("Drop compare for now, build it").

## Why
The run screen read like a debug console (raw JSON, `check`/`web`/`ask` tags, doubled captions, an empty grey box, the whole
description pasted into the placeholder). The app should feel like chatting with Claude: you write, the agent works in
visible steps you can open, then it answers, and you keep asking below.

## Goals
- No mode buttons anywhere. One message box; the router (`lib/router.ts`) already handles a URL, a company name or a description.
- Your message is a chat bubble on the right.
- The agent's turn shows its steps one by one, in plain English: a spinner while running, a check when done, a cross on failure.
  Click a step to open its details (what it looked at, what it found, credits and time). No JSON, no tool names, no vendor names.
- While running: one status line (current step, clock, credits). Never an empty box: before the first step, a "Reading your message" row.
- When done: the steps fold under one line ("Worked for 3m 12s · 14 steps · 108 credits"), click to reopen; the brief follows as the reply.
- The follow-up box stays at the bottom ("Ask a follow-up…"), with Stop while running.
- The chat's name is the business name the agent found, not the whole description (sidebar title, follow-up context).

## Non-goals
- Compare two companies (dropped for now; saved compare/research chats still render).
- Server or stream changes. Only `app/` screens and `app/analyze/run-view.ts` helpers.

## Approach
Rebuild the existing screens (`RunView`, `Thread`, the start screen in `ResearchApp`) on the stream that already runs.
Rejected: ai-elements components (ruled out earlier, heavy), AI SDK `useChat` (server stream rewrite before the deadline).

## Calls made by the builder
- Stage headings stay as small muted dividers between steps (a 20-step run needs grouping).
- The landing hero drops its "One competitor" tab too, so landing and app agree.
- The "Session · N credits" line and the "Every claim links to its source." footer go; credits show per turn.
