# Hookd Engineering Implementation Plan

**Status:** Active YouTube-first roadmap  
**Product name:** Hookd (temporary working name)  
**Owner:** InfiniTechnologies

## Delivery principles

- Deliver integrated, reviewable milestones rather than isolated demos.
- Preserve working functionality and avoid unnecessary rewrites.
- Keep all credentials out of source control.
- Require automated checks before merging.
- Distinguish implemented functionality from planned capabilities.
- Keep platform integrations within documented API permissions and policies.
- Measure AI quality, latency, provider quota, and cost.
- Do not activate hosting, deployment, trials, or billing during product development without explicit approval.

## Phases

### 1. Repository and engineering foundation
Monorepo conventions, workspace tooling, service boundaries, CI, local development, documentation, and security baseline.

### 2. Backend and database foundation
NestJS API, PostgreSQL, Prisma migrations, identity, sessions, workspaces, roles, tenant isolation, audit events, and API contracts.

### 3. YouTube data foundation
Authorized OAuth, YouTube API adapter, creator/channel/video metadata, historical metric snapshots, ingestion, provenance, and quota management.

### 4. Creator intelligence
Niche classification, creator matching, competitor research, outlier detection, trend discovery, and content opportunities, including idea-to-niche discovery for new creators.

### 5. Video upload analysis — retired from launch scope
The original pre-publication upload workflow is not part of the confirmed product. New uploads and media processing are disabled. Historical code, database tables, and migrations are retained temporarily so the transition is non-destructive; they must not be re-enabled or provisioned as launch dependencies.

### 6. Web dashboard and agency workspace
Creator analytics, discovery, research, saved items, reports, AI assistant, client workspaces, and collaboration.

### 7. Commercial systems
Plans, payment-provider adapters, subscriptions, entitlements, usage metering, onboarding, and notifications.

### 8. Production readiness and launch
Security review, end-to-end validation, backups and restore tests, monitoring, deployment controls, beta, and launch. Hosting/deployment work is a separate track and is not a prerequisite for product development.

### 9. Post-launch platform expansion
TikTok and Instagram integrations only after YouTube launch, subject to provider approval, available APIs, and a shared platform adapter contract. Flutter mobile application follows separately.

### 10. Audience and growth intelligence
Provider capability states, authorized audience/growth reporting, and publishing activity.

### 11. Shared Hookd Intelligence Engine
One authenticated, workspace-scoped intelligence contract shared by web, extension, and future mobile clients.

### 12. Advanced creator intelligence
Cross-reference saved public competitor research, market-topic signals, and benchmark samples against each creator brief. Return transparent comparable-creator relevance, evidence-qualified topic signals, benchmark context, evidence gaps, and testable content experiments. Preserve first-time creator support and clearly distinguish hypotheses from observed evidence.

### 16. YouTube-first, media-free product realignment
Remove upload workflows from the active product, disable media workers and storage access, make YouTube the only available launch platform, preserve historical schema safely, and align product documentation and UI. See the Phase 16 decision record for audit findings and acceptance criteria.

### 17. YouTube intelligence excellence
Reduce recurring YouTube API and database costs while improving research freshness. Cache competitor discovery for 12 hours and market-trend research for 6 hours, bypassing usage metering for fresh cache hits. Incrementally scan the newest uploads until the first known video, refresh a bounded set of recent known videos, and write metric snapshots only when values change. Every score must expose its evidence, sample size, freshness, confidence, and limitations. Avoid downloading or storing video media.

### 18. Robust channel-relative outlier intelligence
Separate observed snapshot-to-snapshot view velocity from lifetime views/day proxies. Use a median baseline and median absolute deviation, require at least five videos with comparable observations, exclude snapshot intervals shorter than one hour, classify outlier strength and confidence, and surface evidence and limitations in the Discover experience. Do not claim causality or cross-channel comparisons from within-channel scores.


### 19. Freshness-aware YouTube video refresh
After the first bounded backfill, stop refreshing unchanged video records on every manual sync. Fetch new uploads immediately and refresh existing videos only when their last successful metadata/metric sync is at least 24 hours old. Report videos skipped as fresh separately from videos fetched and metric snapshots skipped.

### 27. Enforce the YouTube-first media-free runtime boundary

The upload-analysis feature was retired from launch scope in Phase 16. Its HTTP guard and worker-entry flag are not sufficient protection if the upload controller, analysis queue, or media worker module remains registered in the API application. Remove those retired modules from the active NestJS runtime so upload endpoints are not mounted and no upload/media worker providers or queue connections are initialized. Preserve historical source files, Prisma models, and migrations non-destructively; do not delete customer data or rewrite schema history. Keep YouTube intelligence, creator discovery, public-first onboarding, and existing workspace features unchanged. Add regression coverage proving the retired modules are absent from the active application module and the worker remains explicitly disabled. No storage bucket, S3 credentials, media-processing provider, paid AI, hosting, deployment, trial, or billing activation is permitted.

## Phase exit requirements

A phase is complete only when its documented acceptance criteria, automated tests, integration checks, security requirements, and relevant product behavior pass. A green unit-test workflow alone is not proof of production readiness. No phase is considered complete based on a plan or documentation alone.

### 28. Close the creator content experiment feedback loop

Turn the evidence-ranked four-week plan into a durable learning loop. Let creators promote recommended ideas into workspace-scoped experiments, record publication status and an HTTPS published URL, and capture creator-entered outcome notes. Reuse existing SavedWorkspaceItem records without schema migrations; enforce workspace membership and editor permissions. Do not infer results, request additional YouTube quota, add media storage, use paid AI, or activate hosting or billing.

### 30. Creator experiment learning intelligence

Summarize reviewed creator experiments into transparent, workspace-scoped descriptive patterns. Group only by the creator's existing content pillar and format, require at least three reviewed experiments with valid timestamped YouTube snapshot deltas per group, and normalize observed metric changes by elapsed hours before calculating medians. Show sample size, creator-entered note coverage, and explicit limitations. Keep insufficient samples visible as insufficient evidence; never infer causality, audience demand, forecasts, or lifetime growth. Reuse existing experiment records and snapshots only; no schema migrations, provider requests, paid AI, media storage, hosting, deployment, trials, or billing activation.

### 29. Experiment performance intelligence

Connect published creator experiments to YouTube videos already indexed in the same workspace. Reuse the latest two stored YouTube metric snapshots to show observed views, likes, and comments changes only when the snapshots are at least one hour apart. Clearly distinguish unpublished, non-YouTube, unmatched, and insufficient-evidence states. Do not make additional YouTube API requests, create snapshots, infer causal impact, add schema migrations, use paid AI, or activate hosting, deployment, trials, or billing.

### 19. Quota-efficient creator benchmarking
Cache benchmark cohorts by workspace and reporting window for six hours. Return cache hits without repeating YouTube search/detail requests or charging another research usage unit. Limit benchmark cohorts to the connected channel plus up to five previously discovered comparable public channels. Surface benchmark coverage, sample sizes, freshness, public-metric limitations, and cache savings in Discover. Do not download or store video media.

### 20. Phrase-aware YouTube topic and opportunity intelligence
Extract adjacent two-word phrases as well as individual keywords from connected-channel and sampled public YouTube titles. Upgrade the market-trend cache payload version so stale unigram-only results are refreshed. Join channel topic evidence with cached public competitor and market-trend samples. Keep lifetime views/day proxies separate from observed snapshot velocity, omit unavailable score components rather than treating missing evidence as zero, and show score coverage and limitations. Expose phrase clusters, market trends, and evidence-qualified opportunities in Discover. Never claim search volume or demand from YouTube Data API title samples.

### 21. Public video-level competitive intelligence
Extend the six-hour YouTube market-trend research with a small cached sample of public video metadata: title, channel, publish date, public views/likes/comments, duration, and external thumbnail reference. Rank examples using an explicitly labeled lifetime views/day proxy, never as live velocity. Show examples alongside phrase trends to help creators study actual content packaging. Do not download or store video, audio, frame, or thumbnail media; do not infer private CTR, impressions, retention, or revenue.

### 22. Intelligent YouTube content opportunity scoring
Combine connected-channel topic coverage and observed snapshot performance with cached public topic publishing activity, sampled competitor video coverage, and title-packaging patterns. Return a bounded, explainable score with component weights, evidence coverage, confidence, competition context, and public examples. Reuse Phase 20/21 cached data; do not add YouTube requests, media storage, paid providers, database migrations, or infrastructure. Never equate publishing volume with search demand or infer private analytics.

### 24. Evidence-backed public-first niche discovery
Join creator-brief niche hypotheses to already-collected, workspace-scoped public competitor candidates and market-topic samples. Expose public creator overlap, related topic signals, and explicit research coverage in the API and Discover UI. Distinguish unresearched terms from terms that were checked but had no matching sample. Keep creator fit as a hypothesis until first-party channel evidence exists; never infer search volume, audience demand, CTR, impressions, retention, or revenue. Reuse cached records only—no extra YouTube requests, media storage, paid AI, migrations, hosting, or billing activation.

### 25. Evidence-backed content strategy and planning
Turn the existing creator strategy and four-week starter outline into a prioritized, actionable editorial plan. Generate concrete ideas from content pillars and preferred formats; rank experiments by evidence readiness (connected-channel observations above cached public context above creator-brief hypotheses); explain each priority; and organize ideas into a four-week sequence. Scores are evidence-readiness labels, never demand, view, growth, or revenue forecasts. Preserve first-time creator support, reuse existing workspace-cached research, and avoid new YouTube requests, media storage, paid AI, database migrations, hosting, or billing activation.

### 34. Actionable competitor publishing experiments
Turn Phase 33's cache-backed public format hypotheses into structured creator experiments that can be added directly to the existing workspace experiment tracker. Reuse the current experiment endpoint and SavedWorkspaceItem records; preserve workspace/editor permissions and existing outcome measurement. Keep public-cache hypotheses distinct from first-party channel evidence and measured results. No schema migrations, additional YouTube requests or quota, research jobs, usage metering, paid providers, media storage, hosting, deployment, trials, or billing activation.

### 35. Evidence-aware experiment review intelligence
Make the experiment tracker guide creators through a safe review lifecycle. Explain what is needed before review, distinguish planned, published, reviewed, and cancelled experiments, and show review guidance that reflects the available stored YouTube snapshot evidence. Permit creator reviews only after publication; allow reviews even when measurements are incomplete, but explicitly ask creators to record the limitation. Keep creator interpretation separate from measured snapshot changes and public-cache hypotheses. Reuse existing experiment records, status fields, notes, and stored snapshots; no schema migrations, new YouTube requests, new snapshots, paid providers, media storage, hosting, deployment, trials, or billing activation.

### 36. Server-side experiment lifecycle integrity
Enforce the experiment lifecycle in the API, not only in the dashboard. Permit PLANNED to move to PUBLISHED or CANCELLED, and PUBLISHED to move to REVIEWED or CANCELLED. Keep REVIEWED and CANCELLED terminal states; allow creator notes only after publication. Validate published links as well-formed HTTPS URLs and freeze the evidence link after review. Preserve workspace membership and editor permissions, and retain incomplete performance evidence as an explicit state rather than blocking honest creator reviews. Reuse existing records and fields; no schema migrations, new YouTube requests or snapshots, paid providers, media storage, hosting, deployment, trials, or billing activation.

### 37. Conflict-safe creator experiment updates
Require dashboard mutations to include the record version they were based on. Reject stale edits with a clear conflict response rather than silently overwriting newer creator notes or lifecycle changes. Keep the version token optional for backwards compatibility with existing API clients, while validating it when supplied. Preserve workspace permissions, lifecycle rules, existing records, and snapshot evidence. No schema migrations, new YouTube requests or snapshots, paid providers, media storage, hosting, deployment, trials, or billing activation.


### 41. Correctly scope creator experiment listing
Filter workspace saved-idea records by the creator-experiment metadata discriminator in the database query before applying the existing 100-record bound. Preserve the current response shape, workspace membership rules, newest-first ordering, and existing records. Add a regression with more than 100 unrelated saved ideas newer than an experiment to prove ordinary saved ideas cannot hide experiments from the tracker or its learning insights. No schema migration, provider requests, new services, paid providers, media storage, hosting, deployment, trials, billing activation, or new workflow triggers.

### 40. Browser regression coverage for experiment recovery
Add a mocked Playwright browser regression for stale creator-experiment saves. Prove that HTTP 409 conflict recovery exposes a retry action when both automatic workspace-scoped reads fail, retries records and insights, preserves unsaved notes, hides the action after successful refresh, and never repeats the rejected mutation. The test must work without a connected YouTube channel or live provider calls. No new workflow triggers, external services, schema migrations, hosting, deployment, trials, or billing activation.

### 39. Recoverable experiment refresh failures
When a conflict response is received but refreshing the experiment tracker or insights fails, expose a dedicated retry action that reloads both resources without reloading the page. Preserve unsaved creator outcome notes, never repeat the rejected mutation, and provide clear success and failure feedback. Hide the retry action after a successful refresh. Reuse existing workspace-scoped endpoints and permissions; no schema migrations, new YouTube requests or snapshots, paid providers, media storage, hosting, deployment, trials, or billing activation.

### 38. Creator experiment conflict recovery
When an experiment save receives HTTP 409 Conflict because another workspace member changed the record, refresh the experiment list and descriptive insights from the API without retrying the rejected mutation. Preserve the user's unsaved note draft, clearly explain that the latest status has been loaded, and require the user to review the latest state before attempting another save. Expose HTTP status codes through a typed web API error while preserving existing error messages and authentication behavior. Keep workspace permissions, server-side conditional writes, lifecycle rules, and existing snapshots unchanged. No schema migrations, additional YouTube requests or snapshots, paid providers, media storage, hosting, deployment, trials, or billing activation.

### 31. Public-first creator opportunity explorer
Add a separate workspace-scoped public opportunity endpoint that works without a connected YouTube channel. Reuse only unexpired cached COMPETITORS and version-4 MARKET_TRENDS research. Rank topic research priority using transparent evidence components (recent public publishing, distinct creator coverage, observed publishing-count change, matching public video examples, and available competitor context); omit unavailable components and expose evidence coverage. Include matching public creator/video references, research freshness, next-step guidance, and explicit limits. Keep personalized connected-channel opportunity scoring unchanged. No YouTube API calls, quota use, usage-metered research, paid AI, migrations, media storage, hosting, deployment, or billing activation.

## Current product milestone

Phases 16 through 25 are implemented on the verified YouTube-first development line. Phase 24 connects public evidence to creator-brief niche hypotheses. Phase 25 adds an explainable, prioritized four-week content plan to the discovery response. Phase 27 hardens the Phase 16 media-free runtime boundary by ensuring retired upload, queue, and media-worker modules are not registered in the active API application. Phase 28 adds workspace-scoped creator experiment tracking with creator-entered outcomes. Phase 29 connects published YouTube experiments to existing timestamped metrics without new provider requests. Phase 23 delivers a public-first creator workflow for workspaces with no connected YouTube channel. Idea-to-niche discovery and public competitor research must remain usable without a channel; public market trends can build from discovered public competitors. Personal channel overview, channel-relative outliers, connected-channel topic clusters, and personalized opportunity ranking remain explicitly channel-dependent. A real connected creator account review is deferred until the user chooses to connect one; it is not a blocker for public-first development. The readiness endpoint and Discover UI must state these capability boundaries. Hosting, deployment, trials, and billing activation remain out of scope.


### 42. YouTube-first Chrome extension public opportunity explorer
Align the Chrome extension with the confirmed media-free YouTube-first product. Add a workspace-authenticated public opportunity explorer that reads only existing, unexpired cached public competitor and market-trend research through the shared intelligence API. Support an optional topic filter and show research status, sample coverage, priority, creator/video examples, next steps, and limitations. Preserve channel-free niche discovery and clearly distinguish research priority from demand or forecasts. Remove retired upload/storage host permissions and update extension documentation/branding; keep the Studio content script passive. No new provider calls, research jobs, schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, or workflow triggers.
### 43. Actionable public evidence links in the Chrome extension
Make cached public opportunity examples directly investigable from the extension. Add safe, canonical YouTube watch and channel links for valid provider IDs, open them in a separate tab with opener isolation, and omit links when identifiers are malformed or unavailable. Preserve the cache-only workspace-scoped API contract, research labels, and channel-free workflow. No new provider requests, media access, schema migrations, paid services, hosting, deployment, trials, billing activation, or workflow triggers.


### 45. Recover the Chrome extension from expired sessions
Preserve HTTP status information for extension API errors. When a protected request for the active session/workspace returns HTTP 401 Unauthorized, clear the stale browser-session credentials and workspace data, return the popup to sign-in, and explain that re-authentication is required. Apply this to initial platform/media loading, creator discovery, and public opportunity research. Ignore stale authentication failures from previous workspaces or sessions. Keep non-authentication errors visible without signing the user out. No API contract or token-lifetime changes, provider requests, research jobs, quota use, schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, or workflow triggers.

### 44. Workspace-safe asynchronous extension research
Prevent delayed creator-strategy and public-opportunity responses from a previous workspace or signed-in session from appearing after the user switches workspaces or signs out. Scope each request to the active session token and workspace, ignore stale success and error responses, and release the loading state when the active workspace changes. Preserve existing API contracts and cached-research behavior. No new provider requests, schema migrations, paid services, hosting, deployment, trials, billing activation, or workflow triggers.

### 48. Workspace-safe dashboard data loading
Prevent delayed dashboard reads from a previous workspace or signed-in session from overwriting the currently selected workspace's readiness, overview, saved items, creator experiments, experiment insights, platform capabilities, connected accounts, or creator media. Invalidate pending reads when the workspace effect is cleaned up, clear prior workspace data while the next workspace loads, and apply results only while the originating request scope remains active. Preserve existing workspace-scoped API contracts, permissions, and manual refresh behavior. No provider requests beyond existing dashboard reads, schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, or new workflow triggers.

### 47. Serialized Chrome extension session storage
Serialize extension browser-session storage writes and clears so workspace preference updates, successful sign-in persistence, sign-out cleanup, and expired-session recovery cannot finish out of order. Keep local sign-out effective when storage is unavailable and surface persistence failures without discarding a successful in-memory sign-in. Preserve the existing session format, authentication API, workspace authorization, and restore validation. No authentication contract or token-lifetime changes, provider requests, YouTube quota, research jobs, schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, or new workflow triggers.

### 46. Race-safe Chrome extension session restoration
Guard the asynchronous browser-session storage read so a delayed restore cannot overwrite a newer sign-in or resurrect a session after sign-out or expired-session recovery. Validate that restored sessions contain workspaces and that the saved workspace belongs to the restored session, otherwise fall back to the first available workspace. Keep sign-in available if storage restoration fails. No API authentication contract or token-lifetime changes, provider requests, research jobs, quota use, schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, or workflow triggers.

### 49. Testing-readiness hardening
Strengthen the Chrome extension automated gate by running its TypeScript type-check before the existing production build. Document repeatable API, dashboard, and extension testing commands; provide a safe manual extension smoke-test procedure; and clearly distinguish mocked/disposable CI coverage from live YouTube OAuth, multi-user security, and production operational validation. Keep existing test frameworks and product contracts. No provider requests or quota use, schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, secrets changes, or new workflow triggers. See `docs/engineering/PHASE-49-TESTING-READINESS.md`.


### 50. Automated Chrome extension popup regression coverage

Exercise the built WXT popup in Playwright using the repository's existing browser-test dependency and conventions. Add deterministic browser journeys for initial sign-in rendering, successful mocked authentication and workspace selection, workspace switching, sign-out, and expired restored-session recovery. Serve only the built popup from a local test server, stub Chrome session storage, and intercept API responses; never use real accounts, production credentials, live YouTube/provider requests, or production data. Run extension type-check, build, and browser tests in Extension CI. Keep the existing extension architecture and avoid a second browser-test framework, schema migrations, media storage, paid services, hosting, deployment, trials, or billing activation. See `apps/extension/PHASE-50-EXTENSION-BROWSER-TESTS.md`.


### 51. Chrome extension package and permission verification

Add a release gate that inspects the generated WXT Chrome extension manifest after the production build. Require Manifest V3, the expected Hookd extension identity, only the `storage` permission, and host access limited to the configured Hookd API origin plus YouTube Studio. Reject broad host permissions and content-script matches outside YouTube Studio. Run the check in Extension CI before popup browser tests. Preserve the existing extension architecture and permissions; no live account, provider requests, quota use, production credentials, media storage, schema migrations, paid services, hosting, deployment, trials, billing activation, or Chrome Web Store submission. See `apps/extension/PHASE-51-PACKAGE-VERIFICATION.md`.


### 52. Notification worker observability

Expose independent liveness/readiness and operational metrics for the dedicated notification outbox worker. Track successful polling, stale heartbeats, consecutive polling failures, pending email outbox depth, terminal failures, successful deliveries, and failed delivery attempts. Add a private-network health endpoint, Prometheus-compatible metrics, and a production Compose worker health check. Keep the retired upload worker explicitly disabled. Do not add a monitoring vendor, external alert route, schema migration, paid service, secret, payment activation, production deployment, or public health endpoint. See `docs/engineering/PHASE-52-WORKER-OBSERVABILITY.md`.
