# Phase 35 — Evidence-aware experiment review intelligence

## Product intent

Make the experiment tracker clearer and safer at the moment a creator reviews a publishing experiment. Creators should understand whether an experiment is planned, published, reviewed, or cancelled; what evidence is available; and what a review does—and does not—mean.

## Implementation

- Add lifecycle-specific guidance to each tracked experiment.
- Keep planned experiments from being marked reviewed before publication.
- Keep cancelled experiments out of the review action while retaining them in workspace history.
- Allow published experiments to be reviewed even when YouTube performance evidence is incomplete; explain what is missing rather than blocking creator learning.
- For available snapshot comparisons, remind creators to interpret observed changes alongside their goal and context.
- Clearly distinguish creator-entered notes from measured snapshot changes and public-cache hypotheses.
- Reuse the existing experiment status, outcome note, performance status, and stored snapshot fields.

## Evidence and lifecycle safeguards

- A creator review is an interpretation, not proof that the experiment caused a result.
- Snapshot deltas remain descriptive observations between stored capture times.
- Missing or insufficient snapshots must remain explicit; do not substitute zero or estimate performance.
- Public competitor hypotheses remain distinct from first-party channel observations.
- Planned and cancelled experiments cannot be marked reviewed through the review action.

## Cost and data safeguards

- No additional YouTube API requests, quota use, research jobs, or snapshots.
- No schema migrations, new tables, paid AI/providers, media storage, hosting, deployment, trials, or billing activation.
- Preserve workspace membership and existing editor permissions.

## Acceptance criteria

- Planned experiments show publication guidance and cannot be saved as reviewed.
- Published experiments can be reviewed with or without measured performance.
- Incomplete evidence is explained in the tracker; it does not become a fabricated metric.
- Reviewed experiments clearly identify notes as creator-entered interpretation.
- Cancelled experiments remain visible for history but cannot be reviewed.
- Web typecheck/build and browser checks, API CI, Deployment CI, Repository CI, and Security Checks pass before merge.
