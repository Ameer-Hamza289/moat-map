# ADR 0012: Verified voice of the customer

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The pitch says the brief shows real customer complaints with links. Before this change:

- The model wrote a one-sentence paraphrase. We checked that the cited page existed, but not that it said what the paraphrase claimed.
- Each page was cut from the top to about 1,100 characters on Groq. On review sites that mostly kept navigation and the vendor's blurb, and lost the "cons".
- Themes were free text, so complaints could not be counted or ranked.
- The `about` field was not checked against the companies in the run.

## Decision

All in `lib/voice.ts`. The checks are deterministic and cost no Olostep credits.

1. **Read the right part of the page.** `complaintPassages()` scores paragraphs by complaint signals (cons, dislikes, low stars, "switched", "too expensive") and keeps the best ones in page order within the budget.
2. **Verbatim quotes, checked in code.** Each complaint must carry the customer's exact words. `verifyQuote()` normalizes case, punctuation and quote marks, then requires the quote, or each part split on "...", to appear on the full page we read. Any complaint that fails is dropped and counted as `unverified`.
3. **Attribution.** `attribute()` maps the complaint to a known company: by label, then by the only company the quote names, then by the only company the page title names. A complaint that can't be attributed is dropped.
4. **Fixed themes and severity.** There are 10 fixed themes, and free labels are mapped onto them. Severity is 1 (annoyance), 2 (real problem) or 3 (dealbreaker or churn).
5. **Pain matrix.** `painMatrix()` counts mentions and summed severity per company and theme. Gap analysis receives it and is told to weigh ideas toward high-pain themes. The brief shows it as a company × theme table, above the quotes.
6. **Measured.** The run records `quality.voice` (proposed, verified, unverified, unattributed, companies covered). The eval reports *complaint quotes verified* and *complaint coverage*.

## Consequences

- Every complaint in the brief can be checked by opening its link and finding the sentence.
- Fewer complaints may survive than before, because paraphrases are now dropped. The second worker is asked when fewer than 6 pass.
- **Measured on plausible.io:**
  - 7 of 7 proposed quotes were found on their pages, and 3 of 4 companies had at least one complaint.
  - Reddit contributed a complaint, where it had contributed none before.
  - The run cost 121 credits and $0.07.
- **Known gaps, in the [backlog](../../BACKLOG.md):**
  - Coverage per company depends on one shared competitor search.
  - Recency is not weighted.
  - A review site can host a same-name company's page.

## Addendum: Reddit search per company (same day)

The broad searches ranked review sites first, so Reddit gave about 1 page in 10. Now each company also gets its own Reddit search (`VOICE_REDDIT_PER_COMPANY=2`, about 17 credits each). Extraction is split into batches of 8 pages that alternate between the two worker models, so each page keeps its share of the context.

**On plausible.io, against the run before this change:**

| | Before | After |
| --- | --- | --- |
| Verified complaints | 7 | 24 |
| From Reddit | 1 | 14 (9 threads read, all with text) |
| Companies covered | 3 of 4 | 4 of 4 |
| Quotes verified | 7 of 7 | 24 of 26 |
| Complaint credits | 40 | 108 |
| Run cost | $0.07 | $0.11 |

