# Creator Intelligence API

The first intelligence milestone turns authorized YouTube channel snapshots into explainable, channel-specific signals.

All routes require a valid Hookd access token and active workspace membership:

- `GET /api/v1/intelligence/workspaces/:workspaceId/overview`
- `GET /api/v1/intelligence/workspaces/:workspaceId/outliers`
- `GET /api/v1/intelligence/workspaces/:workspaceId/topics`
- `GET /api/v1/intelligence/workspaces/:workspaceId/opportunities`

## Current capabilities

- Channel overview with tracked views, recent publishing activity, median daily view velocity, and top-performing videos.
- Outlier screening using daily view velocity relative to the connected channel's median.
- Lightweight topic extraction from video titles and tags.
- Topic-level opportunity hints with example titles, performance signals, confidence labels, and explicit limitations.

## Methodology and limitations

The current engine is a deterministic baseline, not a trained machine-learning model. It uses up to 500 public or unlisted videos from the connected channel and the two most recent stored metric snapshots per video. When two snapshots exist, velocity is estimated from the change in views between captures; otherwise lifetime views divided by video age is used as a fallback.

Outlier scores are within-channel comparisons. They are not normalized across channels and do not establish causation. Topic extraction is keyword-based, not semantic. Opportunity hints do not yet include competitor coverage, search demand, audience demographics, or cross-channel trend data. Confidence labels reflect sample coverage, not statistical confidence intervals.

The next intelligence iteration should add authorized public competitor discovery, comparable-channel benchmarks, time-windowed trend signals, and semantic topic clustering with evidence provenance.
