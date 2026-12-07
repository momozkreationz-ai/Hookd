# Creator Intelligence API

All routes require a valid Hookd access token and active workspace membership.

## Channel intelligence

- `GET /api/v1/intelligence/workspaces/:workspaceId/overview`
- `GET /api/v1/intelligence/workspaces/:workspaceId/outliers`
- `GET /api/v1/intelligence/workspaces/:workspaceId/topics`
- `GET /api/v1/intelligence/workspaces/:workspaceId/opportunities`
- `GET /api/v1/intelligence/workspaces/:workspaceId/trends?window=7d|30d|90d`

## Creator discovery and market intelligence

- `POST /api/v1/intelligence/workspaces/:workspaceId/discovery/ideas`
- `POST /api/v1/intelligence/workspaces/:workspaceId/discovery/competitors`
- `GET /api/v1/intelligence/workspaces/:workspaceId/benchmarks?windowDays=7|30|90`
- `GET /api/v1/intelligence/workspaces/:workspaceId/market-trends?windowDays=7|30|90`
- `GET /api/v1/intelligence/workspaces/:workspaceId/research`

See [Creator Intelligence Phase 2](./CREATOR-INTELLIGENCE-PHASE-2.md) for request behavior, configuration, score methodology, quota implications, provenance, privacy boundaries and limitations.

## Current methodology

- Connected-channel insights use authorized public/unlisted channel video metadata and stored metric snapshots.
- Outlier scores are within-channel comparisons; they do not establish causation.
- Idea-to-niche classification uses OpenAI embeddings against a curated taxonomy when configured, otherwise an explicitly labeled lexical fallback.
- Competitor discovery and market research use official YouTube Data API v3 public endpoints only.
- Public competitor benchmarking uses like-for-like publication windows, sample sizes and lifetime views divided by video age as a proxy for daily view velocity. It is not private Studio analytics.
- Opportunity scores expose their component breakdown and evidence references. They are prioritization heuristics, not probabilities or proof of unmet demand.
- Trend analysis compares equal-length windows and labels insufficient baselines rather than inferring momentum from missing data.
