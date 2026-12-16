# Phase 11 — Hookd Intelligence Engine

## Delivery status

In progress. This phase builds on the existing Phase 4 Creator Intelligence foundation and Phase 10 audience/growth capabilities. It must not duplicate or silently replace those systems.

## Product objective

Deliver one shared intelligence engine through the existing authenticated API. The web dashboard, Chrome extension, and Flutter app are clients of the same workspace-scoped engine; they must not implement separate recommendation logic or hold provider credentials.

The engine should help a creator decide:
- which niche and sub-niche to test;
- which public creators are relevant comparables;
- what competitor and market signals are actually observable;
- which topics show repeat performance or changing publishing activity;
- what content experiments to run next; and
- what evidence is missing before making a confident decision.

## Existing capabilities retained

- Idea-to-niche classification using a curated taxonomy, with optional semantic embeddings.
- Public YouTube channel discovery and comparable-channel benchmarking.
- Workspace-channel outlier screening, topic clustering, opportunity heuristics, and trend comparisons.
- Evidence-backed upload analysis and feedback/outcome capture.
- Phase 10 audience/growth reports and explicit provider capability states.

## Phase 11 workstreams

1. **Creator strategy for every stage.** A first-time creator must be able to submit interests, skills, idea, intended audience, goals, and formats without connecting a channel. Existing creators may receive additional evidence from their synced channel. The response distinguishes profile hypotheses from observed channel evidence.
2. **Evidence-first content planning.** Return a positioning hypothesis, content pillars, a four-week starter plan, a clearly labelled experimental cadence, and validation steps. Do not present a generic cadence as a forecast or promise of growth.
3. **Creator and competitor matching.** Reuse official public YouTube discovery and benchmark paths. A search result is a candidate, not a verified competitor. Preserve provider provenance, sample size, freshness, coverage, and limitations.
4. **Trend and opportunity intelligence.** Keep within-channel and public multi-channel signals distinct. Missing baselines and unsupported metrics remain unknown, never zero. Scores remain heuristics, not demand probabilities.
5. **Shared client integration.** The web, extension, and mobile clients call the same API contracts. No separate local scoring engines or provider credentials.
6. **Security, privacy, and cost controls.** Every request remains authenticated and workspace-member scoped. External embedding calls require an explicit API request opt-in; deterministic classification is the default. Provider research remains on documented official APIs, subject to quota and permission limits.

## Current implementation in this branch

- Added a reusable deterministic strategy builder that returns creator stage, positioning hypothesis, evidence-labelled pillars, a four-week starter plan, and validation steps.
- First-time creator strategy works without a connected YouTube channel.
- Intelligence, niche-discovery, and public-comparison paths exclude revoked YouTube connections from workspace-owned channel evidence.
- Semantic embedding calls now require explicit request opt-in. Normal web/mobile/extension requests use the deterministic fallback and do not invoke a paid embedding provider.
- Added a creator strategy surface to the Chrome extension using the same workspace API used by web and mobile.
- Added API tests for first-time creators, evidence labels, content plan shape, and embedding opt-in behavior.

## Acceptance criteria

- New creators can receive a useful starter strategy without a connected channel.
- Existing channel data is included only when present and is labelled as a sampled source, not complete market evidence.
- Public comparables are described as candidates; public lifetime metrics are not treated as historical snapshots.
- No recommendation claims an underserved market or revenue potential without supporting demand evidence.
- External AI/provider calls do not occur implicitly; user consent and configured credentials are both required.
- Workspace membership and entitlements are checked server-side on every API request.
- Web, extension, and mobile use the same API response contract.
- API, web, extension, mobile, repository, security, and deployment checks pass on the final PR head.
- Documentation distinguishes implemented behavior from unavailable provider capabilities and external launch prerequisites.

## Explicit boundaries

- No scraping, private endpoints, individual viewer inference, or platform-policy circumvention.
- No fabricated metrics, guaranteed growth, predicted earnings, or unsupported demographic insights.
- The current curated lexical niche taxonomy is English-language; multilingual classification is not yet validated and must not be presented as full language coverage.
- No new paid infrastructure, provider spend, billing activation, public deployment, or production release without explicit approval.
- No schema migration unless the reviewed implementation proves it is necessary.
