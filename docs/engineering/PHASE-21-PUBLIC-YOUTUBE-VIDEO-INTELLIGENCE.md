# Phase 21 — Public YouTube video-level competitive intelligence

**Status:** Implementation in progress  
**Target branch:** phase21/youtube-competitive-video-intelligence  
**Depends on:** Phase 20 merged to develop  
**Scope:** Enrich existing public market-trend research with video-level examples using the same YouTube requests. No video or image media storage.

## Audit findings

The market-trend service already searched the connected channel and up to five public comparable channels, fetched public view counts, and extracted phrase trends. It discarded the per-video public metadata after aggregation, so creators could see which phrases were appearing more often but not the actual public video examples, title packaging, duration, or channel context behind those signals.

The existing search response already provides title, publish date, channel title, and thumbnail references. The existing video-detail request can return public statistics and duration in the same quota-costed request.

## Changes in this phase

1. Extend the existing video-detail request to include public statistics and content duration; this does not add another API request.
2. Retain a bounded sample of public video metadata from the existing search results.
3. Include title, video ID, channel ID/title, publication date, public views/likes/comments, duration, title length, and an external thumbnail URL.
4. Calculate a lifetime views/day proxy and public engagement rate when the underlying counts are available.
5. Rank and return at most 30 public video examples in the six-hour market-trend cache.
6. Version the market-trend payload to version 4 so older phrase-only cache entries refresh once.
7. Show up to 12 public video examples in Discover alongside phrase trends.
8. Label views/day as an age-adjusted lifetime proxy, not live momentum.
9. State clearly that CTR, impressions, retention and private revenue are not available for competitor videos.
10. Add tests for public metadata, duration parsing, ranking, quota accounting, cache response and no-media handling.

## Cost behavior

- Reuses the existing search.list and videos.list calls; no additional YouTube request is introduced.
- Uses the existing six-hour market-trend cache.
- Stores at most 30 video metadata examples per cached market-trend result.
- No new provider, schema migration, storage bucket, or paid AI call.

## Media and privacy boundaries

- Hookd stores public metadata only for the short-lived research cache.
- Thumbnail URLs are external references rendered by the client; Hookd does not fetch or store thumbnail bytes.
- No video files, audio, frames, or extracted media are downloaded or stored.
- Views/day is lifetime views divided by video age, not observed live velocity.
- Public competitor CTR, impressions, retention and revenue are not exposed by this workflow and must not be inferred.

## Acceptance criteria

- Market-trend results include a bounded topVideos sample and sampledVideoCount.
- Video examples include public metadata, duration, thumbnail reference, views/day proxy, engagement rate when available, and title length.
- Ranking uses the age-adjusted lifetime proxy and is labeled accurately.
- Existing quota accounting remains unchanged at one search request plus one video-detail request per channel batch.
- Cache version 3 is not served as current version 4 video-level research.
- Discover renders public examples without downloading media.
- API and web builds, full tests, security checks, repository CI, and production-image validation pass.
- No hosting, deployment, trial, billing activation, or new paid service is introduced.
