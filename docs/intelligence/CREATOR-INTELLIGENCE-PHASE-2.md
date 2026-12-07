# Creator Intelligence Engine — Phase 2

**Status:** Integrated implementation submitted for CI validation  
**Target branch:** `develop`

## Delivered capabilities

### 1. Semantic idea-to-niche classification
- Accepts idea, interests, skills, intended audience, goals, preferred formats and constraints.
- Uses OpenAI text embeddings (`text-embedding-3-small` by default) against a versioned niche/sub-niche taxonomy when `OPENAI_API_KEY` is configured.
- Returns primary and adjacent niche hypotheses, similarity scores, confidence labels, provider/model and taxonomy version.
- Falls back to deterministic lexical matching when embeddings are unavailable and labels that method explicitly.
- Persists classification provenance and up to 30 connected-video source IDs in tenant-scoped research records.
- Works without a connected YouTube channel; connected-channel evidence is additive, not required.

### 2. Public competitor discovery
- Uses official YouTube Data API v3 `search.list` and `channels.list` only.
- Supports a creator topic/query and up to five seed channel IDs.
- Returns ranked candidate channels with public metadata, matched query terms, score components and collection provenance.
- Persists research records for 30 days, scoped to the requesting workspace.
- Candidate rank components: topic relevance, channel activity and public performance scale. Candidates are not automatically asserted to be direct competitors.

### 3. Cross-channel benchmarking
- Compares the connected workspace channel with up to ten discovered public candidates.
- Supports 7-, 30- and 90-day publication windows.
- Returns per-channel sample sizes, median lifetime-views-per-day, public engagement rate where available, subscriber context and freshness.
- Discloses that competitor historical view snapshots are unavailable; lifetime views divided by video age is a proxy, not observed historical velocity.

### 4. Emerging-topic detection
- Adds a multi-channel market-trends endpoint using the connected channel and up to five discovered public candidates.
- Compares equal-length current and preceding 7-, 30- or 90-day windows.
- Returns video and channel coverage, publishing change, example titles, freshness, quota usage and explicit insufficient-baseline states.
- Requires at least three current-window videos and a 50% publishing increase before labeling a topic accelerating.

### 5. Evidence-backed opportunities
- Existing opportunities now expose a 0–100 heuristic score and each component: observed performance, repeat coverage, connected sample coverage and public competitor evidence.
- Includes connected video platform IDs, competitor research reference, sample sizes, freshness and confidence.
- Missing competitor research lowers evidence coverage; it is never interpreted as proof of low competition or unmet demand.

## API

All routes require an access token and active workspace membership:

- `POST /api/v1/intelligence/workspaces/:workspaceId/discovery/ideas`
- `POST /api/v1/intelligence/workspaces/:workspaceId/discovery/competitors`
- `GET /api/v1/intelligence/workspaces/:workspaceId/benchmarks?windowDays=7|30|90`
- `GET /api/v1/intelligence/workspaces/:workspaceId/market-trends?windowDays=7|30|90`
- `GET /api/v1/intelligence/workspaces/:workspaceId/research`
- Existing `overview`, `outliers`, `topics`, `opportunities` and `trends` routes remain.

## Configuration

- `YOUTUBE_API_KEY`: required for public competitor discovery, cross-channel benchmarks and market trends. Use a restricted Google API key with YouTube Data API v3 enabled.
- `OPENAI_API_KEY`: optional for semantic niche classification. Without it, the API uses a labeled lexical fallback.
- `CREATOR_EMBEDDING_MODEL`: optional; defaults to `text-embedding-3-small`.

## Data, privacy and platform boundaries

- Research records are tenant-scoped and cascade-delete with their workspace or creating user.
- Research records expire after 30 days; cleanup/retention enforcement should be included in routine database maintenance.
- Only public YouTube Data API data is used for competitor channels. No Studio scraping, undocumented endpoints or private competitor analytics.
- Do not infer competitor revenue, private demographics or causality from public metrics.
- API quota is reported on discovery, benchmark and market-trend responses. Search calls are quota-expensive; production deployments should set Google API quotas/alerts and consider a per-workspace daily budget before broadening scan sizes.
- User idea briefs are not sent to external AI unless `OPENAI_API_KEY` is configured. When configured, the brief text is sent to the embeddings endpoint; do not include sensitive personal data in creator briefs.

## Known limitations and follow-up hardening

- The niche taxonomy is curated and versioned, not an open-ended trained classifier. Embedding similarity is a ranking signal, not a validated probability.
- Competitor discovery is relevance-ranked YouTube search, not exhaustive market enumeration. The current candidate scoring does not infer video format from channel metadata.
- Public competitor view velocity is estimated from lifetime views and video age; true historical view deltas require repeated collection over time.
- Market trend extraction is lexical and may split semantically equivalent phrases.
- Opportunity scores are transparent prioritization heuristics, not demand forecasts or claims that a topic is underserved.
- Add a scheduled cleanup job for expired research records, integration tests with mocked YouTube/OpenAI responses, quota-budget enforcement, and operational monitoring before production rollout.

## Acceptance checks

- New creators can submit an idea without connecting a channel.
- Semantic and fallback methods are distinguishable; provider/model/taxonomy provenance is returned and persisted.
- Competitor discovery uses official YouTube API methods and persists tenant-scoped source records.
- Benchmarks disclose cohort, time window, sample size, freshness and public-data limitations.
- Multi-channel trends compare equal windows and disclose coverage.
- Opportunity responses expose evidence references, score components and limitations.
- Workspace membership is checked before every research operation.
- API CI, Prisma validation, repository CI and security checks must pass on the PR head and merge commit.
