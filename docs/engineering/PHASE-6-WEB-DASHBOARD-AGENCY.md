# Phase 6 — Web Dashboard and Agency Workspace

## Delivery scope

This is an integrated web product milestone, not a UI-only prototype. The Next.js application consumes the existing authenticated NestJS API and uses the existing workspace membership model as the tenant boundary.

### Creator dashboard
- Authenticated registration and sign-in.
- Workspace switching.
- Connected YouTube channel overview, tracked views, video sample and top performers.
- YouTube OAuth connection hand-off and channel intelligence views.

### Creator intelligence and research
- Existing API-backed topic opportunities, trends, outliers and topic clusters.
- Competitor discovery using the official public-data research service.
- New-creator idea-to-niche discovery with interests and skills brief.
- Save research ideas and workspace resources.

### AI creator assistant
- Workspace-scoped evidence retrieval from connected channels, current research records and upload-analysis findings.
- Optional OpenAI Chat Completions provider configured only on the API service.
- Model configurable with `HOOKD_ASSISTANT_MODEL`, default `gpt-4.1-mini`.
- Deterministic evidence-aware fallback when no provider key is configured.
- System instructions prohibit invented performance, market-demand, demographic and causal claims.
- Prompt/answer audit history is stored within the workspace.

### Agency workspace and collaboration
- Multiple client workspaces using the existing workspace abstraction.
- Existing invitation and role-based member management surfaced in the web app.
- Shared saved items and reports scoped to the active workspace.
- Existing workspace roles remain authoritative; viewers cannot mutate saved items or create reports.

### Reporting and persistence
- Persisted saved workspace items.
- Persisted workspace reports with generated timestamp, connected channel data, research evidence, upload findings and methodology limitations.
- API endpoints for listing, creating and deleting saved items, and listing/creating reports.

## API additions

- `GET /dashboard/workspaces/:workspaceId/saved`
- `POST /dashboard/workspaces/:workspaceId/saved`
- `DELETE /dashboard/workspaces/:workspaceId/saved/:itemId`
- `POST /dashboard/workspaces/:workspaceId/assistant`
- `GET /dashboard/workspaces/:workspaceId/reports`
- `POST /dashboard/workspaces/:workspaceId/reports`

All endpoints require an access token and active workspace membership. Mutating operations enforce workspace role permissions. New tables are introduced by migration `20261207110000_workspace_dashboard`.

## Configuration and deployment

Web service:
- `HOOKD_API_ORIGIN`: deployed API origin, used for same-origin API proxy rewrites.

API service:
- `OPENAI_API_KEY`: optional server-side key for AI assistant responses.
- `HOOKD_ASSISTANT_MODEL`: optional model override, defaults to `gpt-4.1-mini`.
- Existing `APP_WEB_URL`, Google OAuth, database, CORS and session configuration remain required for their respective workflows.

Never expose the OpenAI key or YouTube OAuth credentials to the browser. Apply Prisma migrations as part of API deployment. Configure API CORS to allow the deployed web origin.

## Validation and phase exit

- Prisma schema validation and client generation.
- API typecheck and build.
- Dashboard API tests for workspace scoping, role enforcement, assistant fallback and report persistence.
- Web TypeScript check and production build.
- Existing repository, API, extension and security CI.
- Post-merge workflow validation on the exact merge commit.

Production acceptance still requires environment configuration, database migration deployment, YouTube OAuth callback/CORS verification, and end-to-end tests against the deployed API and web service. CI success alone does not establish production availability.
