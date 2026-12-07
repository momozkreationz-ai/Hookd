# Upload analysis worker

Hookd runs media inspection as a separate worker process so API requests do not wait for video processing.

## Runtime services

- API service: `node dist/main.js`
- Worker service: `node dist/worker.js`
- Both services use the same API image and must share `DATABASE_URL`, `REDIS_URL`, and private object-storage credentials.
- The worker image includes FFmpeg/ffprobe. The API service does not start a queue consumer.
- Set `UPLOAD_WORKER_CONCURRENCY` conservatively; default is 1 because video downloads and probing are memory/disk intensive.

## Processing lifecycle

1. The API verifies the uploaded object's server-side size and content type.
2. It records the upload and enqueues one BullMQ job keyed by analysis ID.
3. The worker downloads the object from the private bucket to a mode-0600 temporary file.
4. It checks the downloaded byte count against the authorized size and invokes ffprobe without a shell.
5. It stores a technical media profile (dimensions, codec, frame rate, duration and audio-track presence), audit events and the terminal status.
6. Temporary files are removed in a finally block. BullMQ retries transient failures up to three attempts. The dedicated worker also runs a retention sweep immediately on startup and every 15 minutes. Abandoned unsubmitted drafts older than 24 hours are cancelled and their pending objects are deleted; source videos are deleted after their configured retention window once an analysis is terminal; sampled frame objects are deleted after their configured derived-asset retention window. Deletion is idempotent and failed storage deletions remain eligible for a later retry. Audit events record each cleanup action.

The worker performs technical media inspection, extracts up to 12 evenly spaced representative JPEG frames (512 px wide) and stores them in the private object bucket, and, when optional transcription is configured, stores a transcript with timestamped speech segments (when returned by the provider) and derives limited transcript-only evidence signals. These include the opening spoken segment, possible explicit call-to-action phrases and recurring terms. Timestamped segments retain provider start/end offsets for later timing and pacing analysis; they are evidence, not a quality score. They are deterministic heuristics with LOW confidence: they do not judge hook quality, infer audience response, establish topic/search intent, inspect visual CTAs, assess pacing or compare competitors. A workspace-authorized analysis detail request returns short-lived (five-minute) signed URLs for the private frames; raw storage keys are not exposed. The dedicated worker deletes frame objects after the configured derived-asset retention window (30 days by default). Each sweep processes up to 100 records per asset class; older eligible records are picked up by subsequent 15-minute sweeps. Sampling is deterministic and evenly spaced, not scene-change detection. A separate deterministic visual-structure pass samples the source at 2 frames per second and records scene-change candidates (FFmpeg scene score threshold 12), black intervals lasting at least 1 second, and freeze candidates lasting at least 3 seconds (noise threshold -50 dB). Up to 50 timestamps/intervals of each type are retained as review cues with MEDIUM confidence. This is not semantic vision analysis, does not identify objects or on-screen text, and does not score editing quality or predict retention. If the FFmpeg filters are unavailable, the worker records the visual-structure stage as unavailable and continues without failing the whole analysis. The frames are not yet sent to a vision model or semantically interpreted. A COMPLETED status means the configured processing stages completed, not that the full Upload Intelligence product is complete.

## Deployment

Create a dedicated worker service from the API Dockerfile and override its start command to `node dist/worker.js`. Configure Redis and all private storage variables on both API and worker services. Ensure the worker service has sufficient ephemeral disk for one source video up to the current 2 GB upload limit. Keep the bucket private.

Required variables: `DATABASE_URL`, `REDIS_URL`, `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_REGION`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY_ID`, `OBJECT_STORAGE_SECRET_ACCESS_KEY`. Optional: `UPLOAD_WORKER_CONCURRENCY`, `FFPROBE_PATH`, `FFMPEG_PATH`, `OPENAI_API_KEY`, `OPENAI_TRANSCRIPTION_MODEL`. Configure an API key only if you approve paid transcription usage.

Retention is enforced by the dedicated worker, not by object metadata or bucket lifecycle rules. Defaults are 24 hours for source videos after upload completion and 30 days for sampled frames after successful processing. Configure `UPLOAD_SOURCE_VIDEO_RETENTION_HOURS` (1–720) and `UPLOAD_DERIVED_ASSET_RETENTION_DAYS` (1–365) on the worker. The worker must remain running for scheduled cleanup; storage deletion failures are logged and retried on later sweeps. Transcript text and findings remain in the database until a separate user-data deletion workflow is implemented.
