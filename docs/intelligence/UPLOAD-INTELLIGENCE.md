# Upload Intelligence — Phase 5 foundation

## Product workflow
1. A creator explicitly selects a local video in the Hookd extension.
2. The extension previews file name, format and size; it does not read or transmit a file until the creator confirms.
3. Hookd records consent and an analysis draft in the creator's selected workspace.
4. A later upload service transfers the selected asset to private object storage using a short-lived, scoped upload authorization.
5. Analysis workers inspect the creator-authorized asset and combine video-level observations with authorized channel context and public competitor evidence.
6. Hookd returns prioritized recommendations with evidence, confidence and a clear explanation. The creator remains in control of all publishing actions.

## API foundation delivered in this phase
- `POST /api/v1/upload-intelligence/workspaces/:workspaceId/analyses` creates a consent-gated draft.
- `GET /api/v1/upload-intelligence/workspaces/:workspaceId/analyses` lists recent workspace drafts.
- `GET /api/v1/upload-intelligence/workspaces/:workspaceId/analyses/:analysisId` retrieves a draft and findings.
- `POST /api/v1/upload-intelligence/workspaces/:workspaceId/analyses/:analysisId/cancel` cancels an eligible draft.
- Workspace membership and editor-level authorization are checked on every route.
- Video metadata is validated; supported initial formats are MP4, QuickTime, WebM and Matroska, with a 2 GB maximum.
- Consent timestamp, creator, workspace and audit event are persisted.

## Recommendation categories
Hook, opening clarity, pacing and structure, title and search intent, description and tags, thumbnail composition, audience fit, topic coverage, differentiation, and call-to-action.

Every recommendation must include evidence, confidence and a rationale. Comparisons should normalize for channel size, video age and format where possible. Correlation must not be presented as causation.

## Privacy and platform boundaries
- The current API stores metadata only. It does not yet accept or store raw video bytes.
- No raw video is retained by this phase; object storage, short-lived upload URLs, automatic expiry and deletion are future implementation tasks.
- The extension must never inspect unrelated pages, extract session cookies, or call undocumented YouTube Studio endpoints.
- YouTube integration remains based on official authorized APIs.
- The creator explicitly initiates analysis and retains control of publishing.
