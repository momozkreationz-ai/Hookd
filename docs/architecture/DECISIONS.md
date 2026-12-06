# Architecture Decision Records

## ADR-0001: Coordinated monorepo with independently deployable services

- **Status:** Accepted baseline
- **Date:** 2026-12-06

### Context
Hookd requires a web application, central API, browser extension, AI service, background workers, and a future mobile client. Separate repositories would add coordination overhead for shared contracts and coordinated changes.

### Decision
Use one GitHub monorepo. TypeScript applications share pnpm workspaces and Turborepo. Python and Flutter retain their native dependency tooling. Deploy services independently when operationally useful.

### Consequences
- Shared contracts and coordinated changes are easier to maintain.
- CI must support path-aware checks and service-specific pipelines.
- The repository does not imply that every service must be deployed separately from day one.
- Cross-service changes require integration tests.
