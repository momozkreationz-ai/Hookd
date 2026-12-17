# Phase 16 — YouTube-first, media-free product realignment

**Status:** Implementation in progress  
**Target branch:** develop  
**Scope:** Product architecture and runtime behavior only. No hosting, deployment, cloud trial, or billing activation.

## Product decision

Hookd launches with YouTube only. It analyzes platform-published public content and owner-authorized channel analytics through documented provider interfaces. TikTok and Instagram follow after the YouTube release. Hookd is not a video host or a video-file analysis service.

## Repository audit findings

### Existing YouTube foundations to preserve

- OAuth state is short-lived, one-time, workspace-bound, and stored with encrypted access/refresh credentials.
- Channel and video metadata are synchronized through the official YouTube Data API.
- Channel and video performance are stored as timestamped snapshots.
- Owner-authorized YouTube Analytics reports support audience demographics, geography, and estimated revenue when the relevant permissions and provider eligibility are present.
- Creator discovery, niche classification, competitor discovery, benchmarks, outlier analysis, topics, trends, opportunities, and advanced creator strategy already exist.
- Research records include evidence/provenance and billing usage metering.

### Mismatches and cost risks identified

1. UploadIntelligenceController exposes draft creation, signed upload URLs, multipart upload, upload completion, feedback, and outcome endpoints.
2. UploadIntelligenceService authorizes video files up to 2 GB and depends on S3-compatible object storage and a background queue.
3. UploadAnalysisWorkerService downloads uploaded videos, probes media, extracts audio and visual frames, and can call external transcription/AI providers.
4. UploadRetentionService periodically deletes source videos and derived frames. Retention is not equivalent to a no-storage architecture: the system still accepts and stores files before expiry.
5. The web dashboard and Chrome extension expose upload-analysis workflows. The old extension copy explicitly authorized uploading selected video files.
6. The platform registry previously presented TikTok and Instagram as implemented/available even though their analytics capabilities were incomplete and the launch decision is YouTube first.
7. YouTube sync is bounded to 200 recent uploads per run, but its quota strategy and incremental-refresh behavior need further optimization.
8. Competitor discovery uses YouTube search.list, which has a materially higher quota cost than several other Data API reads. Research needs explicit budget and cache controls.

## Changes in this phase

- Add a server-side guard that rejects every video-upload-analysis route with a clear not-found response.
- Explicitly disable the upload worker in the worker entry point so retention and media processing do not run.
- Remove the upload-analysis tab and component from the active web dashboard navigation.
- Replace the extension's upload UI with a YouTube-intelligence companion message; no file selection or upload action remains in the active popup.
- Mark TikTok and Instagram as NOT_IMPLEMENTED, remove their capabilities from the launch catalog, and block their OAuth connection and media-sync methods.
- Preserve old Prisma models, migrations, and historical source files during this phase. Do not drop tables or delete customer records as part of a product realignment.
- Update the README, implementation plan, and storage documentation so developers do not provision media storage or accidentally restore retired upload behavior.

## Data policy after this phase

| Data | Policy |
|---|---|
| Public YouTube channel/video metadata | Store only permitted metadata |
| Historical view/like/comment snapshots | Store with timestamps and provenance |
| Creator-authorized YouTube Analytics | Store only permitted aggregated values |
| Competitor research and recommendations | Store with source, freshness, and limitations |
| OAuth tokens | Encrypt at rest; support disconnect/revocation |
| Original videos / competitor video downloads | Never store |
| Extracted audio, transcripts from downloaded media, visual frames | Do not create through a Hookd upload pipeline |
| Thumbnail URLs | Store provider references only; do not download image bytes |

## Phase 16 acceptance criteria

- Upload-analysis endpoints reject requests before any object-storage operation can occur.
- The worker entry point does not enable upload processing or retention sweeps.
- The web dashboard no longer offers upload analysis.
- The extension no longer offers file selection, upload, or retry controls.
- TikTok and Instagram are explicitly marked not implemented and cannot be connected or synchronized through active API methods.
- YouTube OAuth, channel sync, analytics, creator discovery, and existing workspace functionality remain intact.
- Prisma schema and historical migrations remain non-destructively preserved.
- API, web, extension, security, and repository CI checks pass.

## Follow-up phase 17

Improve YouTube research and insight quality: quota-aware public competitor discovery, cached research, incremental channel sync, snapshot deduplication, robust outlier baselines, thumbnail/title intelligence using provider references only, and transparent opportunity scoring. Do not introduce video downloads or media storage.
