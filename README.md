# Hookd

**Hookd** is the temporary working name for InfiniTechnologies' creator intelligence platform. The permanent product name remains subject to naming, domain, and trademark research.

## Product direction

Hookd helps creators and agencies understand creator and video performance, research competitors, discover trends and underserved content opportunities, and make better publishing decisions.

**Launch strategy: YouTube first.** The first release focuses on YouTube channel intelligence, public video research, niche discovery, outlier detection, competitor benchmarking, keyword/topic opportunities, audience insights where authorized, and evidence-based AI recommendations. TikTok and Instagram follow after the YouTube release.

Hookd analyzes platform-published content and authorized platform data. It does not accept creator video uploads, download competitor videos, host video files, or retain extracted audio/frames. The Chrome extension is a companion for creator intelligence, not a video-upload tool.

## Repository architecture

This repository is a coordinated monorepo:

- apps/web — Next.js creator intelligence dashboard
- apps/api — NestJS central API, Prisma database schema/migrations, and worker entry point
- apps/extension — WXT Chrome extension companion
- apps/mobile — future mobile client
- packages/* — shared TypeScript contracts, clients, UI, and configuration as they are introduced
- infrastructure/docker — local development and production Docker Compose definitions
- docs/* — architecture, security, API, engineering, and operational documentation

Core data infrastructure is PostgreSQL with pgvector. Redis/BullMQ is used only where background work is required. **S3-compatible video storage is not part of the YouTube-first architecture and no object-storage bucket or credentials are required.**

## Data handling

- Persist channel/video metadata, timestamped performance observations, authorized creator analytics, research results, and recommendations.
- Encrypt OAuth credentials and enforce workspace isolation.
- Keep provider attribution, collection time, metric availability, and limitations with research and analytics.
- Store external thumbnail/permalink references as metadata; do not copy the underlying media.
- Respect platform API access, quota, privacy, and retention policies.

## Engineering principles

1. Preserve working code and avoid unnecessary rewrites.
2. Keep business logic and authorization in the central API.
3. Isolate customer data by workspace.
4. Use documented, authorized platform integrations.
5. Treat historical metrics as timestamped observations with provenance.
6. Meter expensive API and AI operations; optimize provider quota usage.
7. Test meaningful changes automatically in CI.
8. Never represent planned functionality as implemented.
9. Keep production secrets out of source control.
10. Do not provision paid infrastructure or activate cloud billing without explicit approval.

## Project status

The YouTube data, creator discovery, audience/growth, competitor research, and advanced intelligence foundations are present. Creator video ingestion and secondary-platform connections are disabled; historical schema is preserved non-destructively. Phase 17 adds quota-aware research caching, incremental upload-playlist scanning, and metric-snapshot deduplication. Phase 18 strengthens channel-relative outlier detection by separating observed velocity from lifetime-view proxies and requiring a minimum comparable sample. Phase 19 adds a 24-hour freshness window so manual syncs do not repeatedly fetch recently refreshed videos. Phase 20 adds six-hour benchmark caching, a capped comparable-creator cohort, and a dedicated Discover comparison panel. Phases 16–20 are merged; development continues independently of hosting and deployment.

See the Phase 16 architecture audit at docs/engineering/PHASE-16-YOUTUBE-FIRST-MEDIA-FREE-REALIGNMENT.md and the engineering implementation plan at docs/engineering/IMPLEMENTATION-PLAN.md.
