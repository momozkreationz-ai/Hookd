# Phase 34 — Actionable Competitor Publishing Experiments

## Scope
- Convert Phase 33 public publishing-format hypotheses into ready-to-track workspace experiments.
- Reuse the existing creator experiment endpoint, tracker, and SavedWorkspaceItem storage.
- Include a working title, content pillar, format, rationale, evidence status, and a neutral initial tracker priority.
- Add an in-context action in Discover to save a suggested experiment to the existing tracker.
- Clearly distinguish a public-cache hypothesis from first-party channel evidence and measured experiment outcomes.

## Guardrails
- Use only the Phase 33 response and existing cached public research; no new YouTube API requests, quota use, research jobs, or usage metering.
- No schema migrations, new storage systems, paid providers, media processing, hosting, deployment, trials, or billing activation.
- Preserve existing workspace membership and editor checks on the experiment endpoint.
- The initial 50/100 tracker priority is a neutral starting value, not a performance score or forecast.
- Never claim that a public format caused growth; creators must publish, record outcomes, and compare them with their own channel baseline.
