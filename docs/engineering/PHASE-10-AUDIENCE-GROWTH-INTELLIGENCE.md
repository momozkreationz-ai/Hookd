# Phase 10 — Audience & Growth Intelligence

## Goal
Turn Hookd's existing creator and cross-platform data into trustworthy growth analytics that help individual creators and agencies understand who they reach, what content drives growth, and where to focus next. This phase builds on Phase 9's platform-neutral data model and does not replace YouTube-first functionality.

## Delivery principles
- Implement the complete phase as one integrated milestone and one coordinated pull request.
- Preserve all existing authentication, MFA, workspace isolation, platform connections, saved research, and upload-analysis workflows.
- Use only official provider APIs and permissions already granted to the connected account.
- Never invent audience demographics, geography, retention, reach, or engagement metrics. Unsupported or unavailable metrics must be explicitly marked unavailable, not shown as zero.
- Separate channel-level public metrics from owner-authorized private analytics.
- Include clear date windows, source, last-updated time, sample size, and metric definitions for every comparison.
- Keep individual creators fully supported; agency workspaces may compare multiple authorized client accounts without exposing data across workspaces.
- Do not add paid infrastructure, activate billing, request new provider permissions, or deploy to production without explicit approval.

## Integrated delivery scope

### 1. Audience insight capability model
- Extend platform capability reporting for audience analytics, geography, age ranges, gender, returning/new viewers, watch time, and retention only where the provider exposes each metric to the connected account.
- Model each metric as supported, permission-required, unavailable, or not-applicable.
- Preserve provenance, reporting period, granularity, and provider-specific limitations.
- Keep demographic reporting aggregated; do not expose individual viewer identities.

### YouTube audience analytics implementation
- Uses the official YouTube Analytics API v2 with the already requested YouTube read-only OAuth permission.
- Retrieves aggregated age-group/gender viewer percentages and views by country for 7/30/90-day reporting windows.
- Keeps reports live and server-side; audience payloads and provider tokens are not persisted.
- Reports explicit not-connected, permission-required, no-data, and unavailable states. YouTube may suppress low-volume demographic/geographic rows.
- The API's reporting period ends on the previous UTC day to avoid presenting an incomplete current day.

### Estimated earnings intelligence
- Add an earnings section to Growth with provider-reported estimated revenue, daily trend where the official API supports it, currency, reporting period, source, and retrieval time.
- YouTube earnings use the official YouTube Analytics API `estimatedRevenue` metric only when the connected account already has the optional `yt-analytics-monetary.readonly` permission.
- Do not add that monetary permission to the OAuth request or trigger a consent/reconnect flow without the user's explicit approval. If it is absent, return `PERMISSION_REQUIRED` and explain that no request has been made.
- Label YouTube revenue as an estimate; do not represent it as a confirmed payout. The API does not provide final payout confirmation through this report.
- Do not infer TikTok or Instagram earnings from views or engagement. If the current authorized connection cannot provide official earnings, show `NOT_SUPPORTED` or `PERMISSION_REQUIRED` with an explanation.
- Never combine earnings across currencies without an explicit, sourced exchange-rate conversion. No predictive earnings model is included in this phase.

### Estimated earnings intelligence
- Add an earnings section to Growth with provider-reported estimated revenue, daily trend where the official API supports it, currency, reporting period, source, and retrieval time.
- YouTube earnings use the official YouTube Analytics API `estimatedRevenue` metric only when the connected account already has the optional `yt-analytics-monetary.readonly` permission.
- Do not add that monetary permission to the OAuth request or trigger a consent/reconnect flow without the user's explicit approval. If it is absent, return `PERMISSION_REQUIRED` and explain that no request has been made.
- Label YouTube revenue as an estimate; do not represent it as a confirmed payout. The API does not provide final payout confirmation through this report.
- Do not infer TikTok or Instagram earnings from views or engagement. If the current authorized connection cannot provide official earnings, show `NOT_SUPPORTED` or `PERMISSION_REQUIRED` with an explanation.
- Never combine earnings across currencies without an explicit, sourced exchange-rate conversion. No predictive earnings model is included in this phase.

### 2. Growth analytics
- Add consistent time-window summaries for views, followers/subscribers, publishing cadence, and available engagement metrics.
- Add growth trends and period-over-period comparisons only when comparable snapshots exist.
- Surface content velocity and outlier signals with transparent methodology and confidence.
- Distinguish missing snapshots from genuine zero activity.

### 3. Audience insights
- Add audience geography and age-range summaries when official APIs provide them.
- Display explicit empty/permission states when the account or API does not provide demographic insights.
- Do not infer age, gender, location, or other demographic attributes from names, comments, thumbnails, or other indirect signals.
- Add privacy-safe aggregation thresholds so small groups are not presented as precise audience segments.

### 4. Cross-platform comparison
- Compare platforms only on metrics with compatible definitions, units, time windows, and data provenance.
- Label non-comparable metrics rather than ranking platforms misleadingly.
- Provide a unified creator growth overview while retaining platform-specific detail and source links.

### 5. Web and mobile experience
- Add a Growth section to the authenticated web dashboard and Flutter companion with overview, trends, audience insight views, and estimated earnings capability states.
- Add responsive mobile layouts and loading, empty, stale-data, unsupported-permission, and error states.
- Keep charts accessible with text summaries and clearly labelled date ranges.
- Preserve existing dashboard navigation and all current sections.

### 6. API, storage, and security
- Add additive schema changes only where required; existing records and migrations must remain valid.
- Enforce workspace membership and role checks for every new endpoint.
- Ensure provider tokens remain server-side and encrypted.
- Add data retention and deletion behavior consistent with platform disconnect and workspace deletion flows.
- Never log tokens or sensitive provider payloads.

### 7. Quality and documentation
- Add unit and API contract tests for capability states, metric provenance, aggregation thresholds, time-window comparisons, and unsupported data.
- Add cross-workspace authorization tests and regression coverage for Phase 9 platform connectors.
- Add web end-to-end coverage for connected, disconnected, unsupported, and permission-required states.
- Update provider capability and setup documentation.
- Document external API permissions and app-review prerequisites separately from completed engineering work.

## Acceptance criteria
- Existing YouTube, TikTok, Instagram, upload intelligence, workspace, and billing functionality remains backward compatible.
- Growth metrics are traceable to authorized source records and explicit observation windows.
- Demographic and audience data appears only when supplied by an official API with valid permissions and sufficient aggregation.
- Missing, unsupported, stale, and zero-valued metrics are distinguishable in both API responses and UI.
- Cross-platform comparisons reject incompatible metric definitions and time windows.
- All new endpoints enforce workspace isolation and role authorization.
- API, web, extension, mobile, repository, security, and deployment checks pass on the final phase commit.
- Documentation clearly identifies external credentials, permissions, and provider approvals still required.

## Explicitly out of scope without further approval
- Scraping, private endpoints, browser automation to harvest analytics, or circumventing provider restrictions.
- Inferring individual viewer demographics or identifying viewers.
- Automated posting, paid advertising, or actions on a creator's behalf.
- Paid API plans, new hosting, production deployment, payment activation, or provider spend.
- Claiming audience metrics are available on platforms/accounts that do not expose them.
