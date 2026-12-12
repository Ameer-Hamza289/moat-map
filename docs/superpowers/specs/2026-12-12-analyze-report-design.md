# /analyze result report: one scrolling brief

## Why
The strategy run ends in one long Markdown blob. The run already returns structured
data (`final.strategy`) that the page ignores. The report is what a user or hackathon
judge takes away, and it should deliver what the landing page promises (ranked ideas,
competitor table, changes diff, cited claims), in the landing's visual language.

## Goals
- Render the strategy result from `final.strategy`, not the Markdown.
- Make the evidence visible: every citation chip can be traced to its source.
- Make the top ideas actionable: each opens its plan in place.
- Read well top to bottom, so a demo video can simply scroll it.

## Non-goals
- The empty state and the 2–4 min wait (later passes).
- "Research a company" and "Compare two" results: they keep the Markdown view for now.
- Any server or pipeline change.

## Anti-goals
- A stack of cards. Use type, hairline rules and whitespace, like the redesigned
  before/after section.
- Hiding the evidence, or showing a claim without its citation.

## Approaches considered
- **A. One scrolling brief (picked by the user).** Sections in reading order with a
  sticky index; ideas expand to their plan. Matches the landing and scrolls well on video.
- B. Side menu switching sections. Handles density but feels like an admin tool and
  shows one part at a time.
- C. Ideas first, everything else in a side panel. Most action-oriented, but the market
  picture gets little room. Its best part (idea opens its plan) is folded into A.

## Design
Order of the page:
1. **Header line**: startup name + one-liner, `N rivals · N sources · N credits · time`,
   Copy / Download Markdown (kept; uses `final.text`).
2. **Summary**: `analysis.summary` in large display type.
3. **Ranked ideas**: `analysis.ideas` sorted by score; bar + score, impact / effort /
   confidence, rationale, citation chips. Ideas that have a plan (matched by
   `plan.idea` to `idea.title`) get "Show plan": phases, blockers → fixes,
   success metrics, first week. Top idea open by default.
4. **Where the market is open**: feature gaps (with who has it), switching
   opportunities (from rival, pain, pitch), pricing insights; rows separated by rules.
5. **Competitors**: table of name/site, pricing, strengths, weak spots, latest launch.
   Stacks into rows on mobile.
6. **Since last run**: `changes` as a − / + diff; hidden when empty.
7. **Sources**: numbered list `[n] title-or-host`, links open in a new tab.
8. **Run footer**: claims kept / dropped by the check step, Olostep calls, LLM calls.

Behaviour:
- Citation chip `[n]` → `final.sources[n-1]`. Hover/focus highlights the matching
  source row; click scrolls to it.
- Sticky section index on wide screens (Summary, Ideas, Market, Competitors, Changes,
  Sources), highlighting the section in view.
- Sections fade up once on first view; bars fill once. Reduced motion shows the final state.
- Palette, fonts and helpers come from the landing (`app/(site)`): Cloud/Sky/Horizon/Deep/Ink,
  Bricolage Grotesque, Figtree, JetBrains Mono.

## Left to the builder
- File split (likely `app/analyze/Brief.tsx` used from `ResearchApp`).
- Exact spacing, sizes and copy of section labels.
- Fallbacks when a field is empty (skip the row or section, never render empty headings).
