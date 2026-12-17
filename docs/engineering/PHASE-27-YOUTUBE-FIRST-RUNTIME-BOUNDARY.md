# Phase 27 — Enforce the YouTube-first media-free runtime boundary

**Status:** Implementation on phase-27/lock-youtube-first-runtime  
**Base:** develop  
**Scope:** Runtime registration and regression protection only. No schema changes, hosting, deployment, or billing activation.

## Why this phase is required

Phase 16 retired creator video uploads and media processing from Hookd's launch architecture. The upload controller has a not-found guard and the worker entry point sets UPLOAD_WORKER_ENABLED=false, but the main NestJS application still registered the upload controller module, the media worker module, and the analysis queue module. Keeping retired modules registered creates unnecessary runtime surface area and risks initializing dependencies that the YouTube-first product no longer needs.

## Changes

- Remove UploadIntelligenceModule, UploadAnalysisWorkerModule, and AnalysisQueueModule from the active API application module.
- Keep the standalone worker entry's explicit upload-worker disable flag as defense in depth.
- Preserve the historical upload source files, Prisma models, and migrations. No destructive cleanup or data deletion is included.
- Add regression tests proving retired modules are not registered and the upload worker remains disabled.
- Keep YouTube OAuth, channel synchronization, audience analytics, creator discovery, public competitor research, opportunity scoring, and content planning unchanged.

## Acceptance criteria

- The active API application does not import or register upload-analysis, media-worker, or analysis-queue modules.
- The standalone worker entry explicitly disables upload/media processing.
- Existing upload guard regression coverage remains intact.
- API build, API tests, repository CI, security checks, web CI, and deployment CI pass.
- No media storage bucket, S3 credentials, paid AI provider, cloud trial, hosting deployment, or billing activation is introduced.
- Historical schema and source are retained non-destructively.

## Explicit exclusions

This phase does not implement creator video uploads, media processing, video storage, transcription of uploaded files, frame extraction, or any feature from the retired upload-analysis product track.
