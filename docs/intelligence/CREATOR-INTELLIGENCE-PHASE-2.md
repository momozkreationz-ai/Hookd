# Creator Intelligence Engine — Phase 2

**Status:** In development  
**Target branch:** `feature/creator-intelligence-phase-2`

## Outcome

Move Hookd beyond single-channel keyword hints into evidence-backed creator discovery and market intelligence. Support both established creators and people who have not published yet.

## Integrated workstreams

1. **Semantic niche and topic classification**
   - Classify content hierarchically into niche, sub-niche, and specific themes.
   - Use embeddings/vector similarity for semantic grouping; preserve a deterministic lexical fallback and label it honestly.
   - Store model/provider/version, source references, and classification provenance.

2. **Public competitor discovery**
   - Discover candidate channels from user-provided niches, topics, or seed channels using the official YouTube Data API only.
   - Persist query, source IDs, collection time, and refresh state.
   - Rank candidates using topic similarity, format, content overlap, and public performance signals.
   - Distinguish candidates from verified comparables; never claim access to private analytics.

3. **Cross-channel benchmarking**
   - Compare like-for-like video cohorts and time windows.
   - Prefer view velocity and engagement ratios to raw lifetime views.
   - Disclose sample size, video age, freshness, channel-size differences, and missing data.

4. **Emerging-topic detection**
   - Compare publishing volume and performance across explicit 7-, 30-, and 90-day windows.
   - Detect acceleration against the preceding window, not lifetime popularity alone.
   - Require minimum coverage and return "insufficient data" when evidence is weak.

5. **Idea-to-niche discovery**
   - Accept a creator brief covering idea, interests, skills, intended audience, goals, formats, and constraints.
   - Return ranked niche hypotheses, adjacent sub-niches, content pillars, starter ideas, and comparable public creators.
   - Separate user-brief interpretation from platform evidence.

6. **Evidence-backed opportunities**
   - Expose score components for topic fit, recent performance, competition coverage, momentum, and creator constraints.
   - Attach source references, timestamps, sample sizes, and confidence/coverage labels.
   - "Low competition" means low observed coverage in the collected sample, not proof that competitors do not exist.
   - AI may summarize evidence and generate test ideas but must not invent metrics or sources.

## Proposed API contracts

All routes require an access token and active workspace membership.

- `POST /api/v1/intelligence/workspaces/:workspaceId/discovery/ideas`
- `POST /api/v1/intelligence/workspaces/:workspaceId/discovery/competitors`
- `GET /api/v1/intelligence/workspaces/:workspaceId/benchmarks`
- `GET /api/v1/intelligence/workspaces/:workspaceId/trends?window=7d|30d|90d`
- Evolve the existing opportunities route without breaking its documented compatibility shape.

## Data, privacy, and platform boundaries

- Tenant-scope all briefs and research records; test cross-workspace isolation.
- Clearly distinguish public competitor records from workspace-connected channels.
- Use official YouTube APIs; respect quota, pagination, caching, and retry limits.
- Never scrape Studio, use undocumented endpoints, or claim private competitor metrics.
- Do not infer revenue or private audience demographics from public metadata.
- Keep credentials out of research records and logs. Treat idea briefs as private workspace data.
- Define retention/deletion for derived research and audit sensitive discovery actions.

## Delivery sequence

1. Define schema, DTOs, contracts, and evidence provenance.
2. Implement semantic classification adapter plus honest deterministic fallback.
3. Implement quota-aware public channel discovery and comparable-channel ranking.
4. Implement like-for-like benchmarks and reproducible trend calculations.
5. Implement idea-to-niche and opportunity orchestration.
6. Add unit, API contract, integration, quota, trend-fixture, and tenant-isolation tests.
7. Document configuration, operational limits, migrations, and rollback.
8. Run repository, API, extension, and security workflows; resolve failures before merge.

## Acceptance criteria

- New creators can receive niche hypotheses without connecting a YouTube channel.
- Existing overview and outlier endpoints remain compatible.
- Semantic results carry provenance; lexical fallback is never mislabeled semantic.
- Competitor discovery uses official APIs and clearly states public-data limitations.
- Benchmarks disclose cohort definitions, time windows, sample sizes, and freshness.
- Trends disclose window, sample size, freshness, and coverage status.
- Every opportunity links to evidence and exposes score components and limitations.
- Cross-workspace tests prove that briefs and research cannot leak between tenants.
- CI passes on the PR head and merge commit.

## Non-goals

Automated publishing; competitor content modification; Studio scraping; private revenue/demographic claims; or an autonomous agent executing strategy without creator review.
