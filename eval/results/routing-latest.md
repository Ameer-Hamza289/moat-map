# Routing eval

Run 2026-12-12 17:22 UTC · classifier `openai/gpt-oss-20b` · 52 cases · 0 Olostep credits

| Metric | Value |
|---|---|
| Accuracy (route, need and idea) | 52/52 (100%) |
| Rule-layer cases | 24/24 (100%) |
| Classifier cases | 28/28 (100%) |
| Decided free by rules | 24/52 |
| Classifier calls | 28 answered, 0 failed and fell back (one call per message at most) |
| Junk and small talk blocked | 24/24 |
| Credits avoided on blocked input | ≥ 360 (≥ 15 per message; a full misrouted run is 120-250) |
| Median routing latency | 157 ms |

## Confusion matrix (rows: expected, columns: routed)

| expected \ routed | url | company | description | followup | chat |
|---|---|---|---|---|---|
| url | 7 | · | · | · | · |
| company | · | 4 | · | · | · |
| description | · | · | 7 | · | · |
| followup | · | · | · | 10 | · |
| chat | · | · | · | · | 24 |

## Misses
None.
