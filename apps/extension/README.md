# Hookd Upload Intelligence extension

The extension provides an authenticated, creator-initiated upload and analysis workflow.

## Build configuration

Set `HOOKD_API_ORIGIN` to the API origin and `HOOKD_STORAGE_ORIGIN` to the exact S3-compatible bucket endpoint origin (scheme + hostname + optional port, without a path), then build:

```bash
HOOKD_API_ORIGIN=https://your-api.example.com HOOKD_STORAGE_ORIGIN=https://your-account.r2.cloudflarestorage.com pnpm --filter @hookd/extension build
```

Both configured origins are embedded in the extension and added as narrowly scoped host permissions. Defaults are `http://localhost:3000` for the API and `http://localhost:9000` for local S3-compatible storage.

For a production Chrome installation, add the extension's exact `chrome-extension://<extension-id>` origin to the API's `CORS_ORIGINS` environment variable. Keep the API's existing web-app origins in that comma-separated list. Rebuild/reload the extension after changing its API origin.

## Current workflow

1. Sign in with an existing Hookd account.
2. Choose a workspace where the account has Editor, Admin or Owner access.
3. Select a local MP4, MOV, WebM or MKV video (maximum 2 GB) and optionally add title, description and tags.
4. Explicitly consent to private upload and technical inspection; AI interpretation requires a separate optional consent.
5. The extension creates a workspace-scoped analysis, requests a short-lived signed upload URL, uploads directly to private object storage, and confirms the object with the API.
6. The extension refreshes the analysis status and displays available findings, evidence, transcript and sampled frames.

The access token is stored in `chrome.storage.session`, not persistent local storage, and is cleared when the browser session ends or the user signs out. The current API issues 15-minute access tokens; if one expires, sign in again. The refresh cookie is not copied into extension storage.

## API deployment requirements

- Set `CORS_ORIGINS` to include the exact extension origin and the web app origin. Do not use a wildcard in production.
- Apply the API database migrations and deploy both the API and analysis worker.
- Configure private S3-compatible storage for uploads and sampled frames.
- AI findings require the platform feature flag, provider credentials and the user's separate AI consent. Without them, technical inspection and other enabled deterministic steps can still complete.
- Ensure storage CORS permits browser PUT requests from the extension origin and allows the signed request's `Content-Type` header. Restrict allowed origins to the exact extension origin and required methods/headers.

## Privacy and limits

- The extension does not inspect YouTube Studio DOM/page data, call undocumented Studio endpoints, or automate publishing.
- Video bytes are sent directly to private object storage using a short-lived signed URL; the API receives metadata and verifies the stored object's size and content type.
- Abandoned unsubmitted uploads are automatically cancelled and their pending objects deleted after 24 hours by the dedicated worker. Source videos and sampled frames are removed according to the configured retention windows; ensure the dedicated worker remains running.
- Cancellation is available while the API reports a cancellable state. It cannot interrupt a worker that has already started.
- Videos larger than 32 MB use S3-compatible multipart transfer with 16 MB parts. The extension uploads up to three parts concurrently, requests fresh signed URLs in bounded batches, and asks the API which parts are already stored before retrying. Interrupted transfers resume by skipping verified stored parts and sending only missing parts; the server validates every part size and the final object before analysis. Videos at or below 32 MB continue to use a short-lived single PUT. Configure `HOOKD_STORAGE_ORIGIN` to the exact bucket endpoint when building the extension. In production, configure the bucket CORS policy to allow `PUT` from the exact Chrome extension origin; no wildcard origins are required.\n- The popup shows recent analyses for the selected workspace and allows reopening their findings.\n- Each finding can be marked useful or not useful; feedback is workspace-scoped and saved per member.\n- A completed analysis can be linked to a video on a YouTube channel connected to the workspace. Hookd captures public view, like and comment counts from the official YouTube Data API when requested. The dedicated worker automatically captures another snapshot every 24 hours by default when `YOUTUBE_API_KEY` is configured; change `YOUTUBE_OUTCOME_TRACKING_INTERVAL_HOURS` to adjust the cadence (6–168 hours). The latest 365 snapshots are retained. These public snapshots are not private Studio analytics and do not establish causation.
