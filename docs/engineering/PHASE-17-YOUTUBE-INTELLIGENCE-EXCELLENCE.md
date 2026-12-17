# Phase 17 — YouTube intelligence excellence

## First delivery slice: quota-aware channel synchronization

### Current behavior identified
- Every manual sync re-read up to 200 upload-playlist entries.
- Every candidate video was fetched again even when its metadata and metrics had just been refreshed.
- Each repeated video fetch created another metric snapshot.
- The sync run already records estimated quota units, which this change continues to report.

### Implemented behavior
- First sync performs a bounded backfill of at most 200 recent uploads.
- Subsequent syncs inspect at most the newest 50 uploads, avoiding repeated historical pagination.
- Candidate IDs are deduplicated before detail requests.
- Video metadata and public metrics are refreshed only when a video is new or its last refresh is at least 24 hours old.
- Fresh records are skipped, and the sync response/audit event distinguishes discovered, refreshed, and skipped videos.
- Existing data, OAuth credentials, workspace boundaries, and database schema are preserved.

### Guardrails and limitations
- This is a quota-reduction baseline, not a guarantee of a fixed daily quota: YouTube API costs can change by endpoint and request shape.
- The 24-hour window is a conservative freshness policy for this first slice and should be validated against product requirements.
- The initial history window is intentionally bounded; deeper historical research must use a separately budgeted workflow.
- No video media is downloaded or stored.
- No deployment, hosting, cloud trial, or billing is involved.

### Acceptance checks
- Initial versus incremental sync windows are deterministic.
- New, fresh, stale, duplicate, and cutoff-boundary video cases are covered by unit tests.
- API build, typecheck, API tests, security checks, web, extension, and repository checks pass.
- Review the sync service diff for workspace scoping, error handling, and quota accounting before merge.
