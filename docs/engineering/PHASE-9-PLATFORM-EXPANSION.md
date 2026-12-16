# Phase 9 — Platform Expansion

## Goal
Expand Hookd beyond its YouTube-first foundation without weakening the existing workspace, consent, privacy, and security model. Deliver a platform-neutral integration foundation, permission-aware TikTok and Instagram connectors, a Flutter mobile companion, and cross-platform intelligence foundations as one integrated milestone.

## Delivery principles
- Preserve the existing YouTube integration and all historical data.
- Use only documented, officially supported platform APIs and scopes. No scraping private endpoints, browser DOM harvesting, credential sharing, or circumvention of platform restrictions.
- Treat platform capabilities as different: do not promise equivalent analytics where an API does not expose the data.
- Fail closed when credentials, permissions, app review, or platform access are absent. No fake connected accounts, fabricated metrics, or simulated sync success.
- Keep platform credentials encrypted server-side and workspace-scoped. Revalidate membership and permissions on every sensitive operation.
- Mobile is a companion client for the same authenticated API and workspace model, not a separate identity or data silo.
- Keep development and CI on free/local resources. No provider provisioning, paid API usage, public beta, or payment activation without explicit approval.
- Implement and validate the entire phase as one coordinated pull request; do not split into cosmetic mini-phases.

## Current branch implementation notes

The private Phase 9 branch now contains:
- Additive platform account, OAuth state, media, and metric-snapshot tables.
- Workspace-scoped TikTok and Instagram authorization, encrypted server-side tokens, single-use state, account listing, media sync, local disconnect, and audit events.
- TikTok access-token refresh with refresh-token rotation and provider-side revocation on disconnect.
- Instagram short-lived-to-long-lived token exchange and refresh before expiry.
- A normalized workspace media endpoint covering YouTube, TikTok, and Instagram with source provenance and explicit metric availability.
- Web dashboard, browser extension, and Flutter companion surfaces for platform status and creator media; the extension and mobile client use the existing workspace authentication and MFA flow.

External credentials, TikTok scope approval, Meta app setup/review, and live provider-account verification are not available from repository CI and remain explicit prerequisites. Instagram disconnect currently invalidates the Hookd-side credential; the connector does not claim remote provider revocation. No live accounts, provider metrics, or production configuration are simulated.

## Integrated delivery scope

### 1. Platform-neutral integration foundation
- Define typed platform identifiers, capability declarations, normalized account/channel/video records, sync results, and provider error states.
- Add a registry that reports only implemented capabilities and explicitly distinguishes unavailable, unsupported, permission-required, and disconnected states.
- Keep YouTube as the first working adapter and preserve its current OAuth, token encryption, sync, and data history.
- Introduce additive, backward-compatible schema changes for platform identity and provenance; never reinterpret existing YouTube rows as another platform.
- Enforce unique platform account identity within a workspace and record sync provenance/timestamps.

### 2. TikTok connector
- Implement the documented OAuth authorization-code flow and supported profile/video-list capabilities only where the current TikTok developer product and granted scopes permit them.
- Bind OAuth state to user and workspace, make it short-lived and single-use, encrypt tokens at rest, support disconnect/revocation, and audit lifecycle changes.
- Explicitly report unsupported analytics and metrics rather than estimating or inventing them.
- If required app review or credentials are absent, keep the connector unavailable and provide exact configuration guidance; do not use mock success in production paths.

### 3. Instagram connector
- Support only the official Instagram Graph API access path for eligible professional accounts and the currently approved Meta permissions.
- Implement account linking, token lifecycle, supported profile/media insights, disconnect, and permission-aware capability reporting where credentials and approvals permit.
- Do not promise personal-account support or metrics that Meta does not expose through the granted API.
- Treat Meta app review, business verification, and token configuration as external launch prerequisites, not completed engineering work.

### 4. Cross-platform intelligence
- Normalize supported platform data with explicit source, observation time, metric definition, and confidence/availability metadata.
- Add platform-aware comparisons without comparing incompatible metrics or time windows.
- Keep recommendation evidence traceable to source records. Missing/unsupported metrics must remain missing, not zero.
- Preserve current YouTube-only insight behavior when no other platform is connected.

### 5. Flutter mobile companion
- Add a Flutter app under `apps/mobile` using the existing API authentication, session, workspace, and authorization model.
- Deliver secure sign-in/session handling, workspace selection, connected-account status, core creator dashboard, discovery/research views, saved items, and upload-analysis history/status.
- Keep secrets out of the mobile bundle; all provider tokens and AI credentials remain on the API.
- Provide accessible responsive layouts, loading/empty/error/offline states, and secure local session handling.
- Mobile must not bypass MFA, workspace membership, role checks, or server-side entitlements.

### 6. Operations, privacy, and quality
- Add provider-specific data retention, disconnect, deletion, and permission-revocation behavior.
- Add API contract, OAuth-state, encryption, workspace-isolation, unsupported-capability, and regression tests.
- Add Flutter analyzer/widget tests and documented build instructions.
- Update platform setup and troubleshooting documentation, including exact external app-review and credential prerequisites.
- Keep production beta restrictions from Phase 8 in force until separately satisfied.

## Acceptance criteria
- Existing YouTube OAuth, sync, analytics, and dashboard behavior remain backward compatible.
- Each platform reports its actual capabilities and permission state; unsupported metrics never appear as fabricated values.
- OAuth state is one-time, expiry-bound, workspace-bound, and safe against membership revocation during consent.
- Tokens are encrypted at rest, never exposed to clients/logs, and removed or revoked through disconnect flows.
- Cross-workspace access tests prove platform credentials and imported records cannot leak across tenants.
- Mobile authenticates against the existing API, enforces MFA and workspace authorization, and passes Flutter analysis/tests.
- API, web, extension, repository, security, and deployment CI pass on one final Phase 9 commit.
- Documentation clearly separates tested engineering functionality from external provider approval and production launch prerequisites.

## Explicitly out of scope without further approval
- Public release, production deployment, new paid hosting, provider spend, domain/DNS changes, or payment collection.
- Scraping TikTok or Instagram, unsupported private APIs, automated posting, or actions not explicitly authorized by official APIs.
- Claiming access to demographic, audience, revenue, or retention analytics where platform APIs do not grant them.
- Replacing or migrating the existing YouTube integration.
