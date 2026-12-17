# Phase 17 — YouTube quota-aware and incremental intelligence

**Status:** Implementation in progress  
**Target branch:** phase17/youtube-quota-incremental-intelligence  
**Depends on:** Phase 16 merged to develop  
**Scope:** YouTube data and research efficiency. No media storage, hosting, deployment, cloud trial, or billing activation.

## Goals

1. Avoid repeating expensive public competitor and trend searches when fresh workspace research already exists.
2. Avoid rescanning a creator's entire upload playlist on every channel sync.
3. Refresh a bounded sample of recent known videos so performance history remains useful.
4. Avoid writing duplicate channel/video metric snapshots when provider-reported values have not changed.
5. Expose actual per-run quota usage and cache-hit information to clients and audit logs.

## Implementation

### Research caching

- Competitor discovery cache: 12 hours, scoped by workspace and normalized query. Seed-channel requests bypass the cache because their input set changes the result.
- Market-trend cache: 6 hours, scoped by workspace and reporting window.
- Cache hits return zero newly consumed quota units, include the original cached quota cost for transparency, and do not consume the user's research usage allowance again.
- Cache lookups require both an unexpired record and a recent collectedAt timestamp so older records created under the previous 30-day retention default cannot bypass the new TTL.
- Cache misses retain existing billing, metering, provenance, and limitations behavior.

### Incremental YouTube channel synchronization

- Read up to 500 known video IDs and their latest metric snapshots from the workspace channel.
- Walk the uploads playlist newest-first and stop at the first already-known video ID.
- Discover up to 200 new uploads per run.
- Consider up to 50 recent known videos, reduced by the number of newly discovered videos so the total video-detail batch remains capped at 200. Refresh only those known videos whose last successful sync is at least 24 hours old; skip fresh records.
- Count provider calls in the existing YouTube sync run and return new-video and snapshot counters.
- Persist a video metric snapshot only when view, like, or comment values differ from the latest stored observation.
- Persist a channel metric snapshot only when subscriber, view, video-count, or hidden-subscriber values change.

## Cost expectations

YouTube Data API quota costs are approximate and depend on the API methods called. The current public market-trend routine can call search.list for up to six channels (about 600 quota units) plus video detail reads. A fresh six-hour cache hit avoids repeating those calls. Competitor discovery's search.list request is about 100 units; a fresh twelve-hour cache hit avoids it.

A full 200-video sync can require multiple playlist and video-detail calls. On a normal run with no new uploads, incremental scanning should usually require one channel read, one playlist page, and one video-detail request for up to 50 recent videos. Snapshot deduplication also reduces database write growth.

These are expected reductions, not guaranteed fixed savings. Provider responses, channel activity, and API quota policies determine actual usage.

## Data and privacy constraints

- Continue storing only permitted channel/video metadata, metric snapshots, research outputs, and recommendations.
- Do not download or store video files, audio, or frame assets.
- Keep provider source, timestamps, cache freshness, and limitations visible.
- Do not interpret a cache hit as fresh live data; expose its original collection timestamp.
- Do not use public lifetime view counts as private historical view-rate data.

## Acceptance criteria

- Fresh competitor research is returned without a new YouTube search call or additional usage metering.
- Fresh market-trend research is returned without new YouTube search/video detail calls or additional usage metering.
- Seed-channel competitor searches bypass the general query cache.
- Old research records do not exceed the new cache TTL merely because their stored expiresAt was set to 30 days.
- Channel sync stops playlist pagination at the first known video.
- Sync refreshes a bounded set of stale recent known videos when there are few or no new uploads; records refreshed within 24 hours are skipped.
- Unchanged metric values do not create duplicate snapshots.
- API typecheck, build, unit/integration tests, and all repository CI checks pass.
