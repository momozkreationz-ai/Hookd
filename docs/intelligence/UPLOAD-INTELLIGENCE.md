# Upload Intelligence — AI engine phase

## Product workflow
1. A creator explicitly selects a local video in the Hookd extension.
2. The extension previews file name, format and size; it does not read or transmit a file until the creator confirms.
3. Hookd records consent for basic media analysis. AI-powered interpretation has a separate optional consent.
4. The creator-authorized asset is uploaded to private object storage through a short-lived, scoped upload URL.
5. The worker verifies the object, inspects media metadata, extracts representative frames, optionally transcribes speech, detects deterministic visual-structure signals, and—only when explicitly enabled and consented—requests multimodal AI interpretation.
6. Hookd returns workspace-scoped findings with evidence, confidence, recommendations and AI usage metadata. The creator remains in control of publishing.

## Implemented analysis layers
- Technical media profile: dimensions, codec, duration and audio presence.
- Optional speech transcription: OpenAI transcription endpoint when configured; otherwise skipped.
- Timestamped transcript segments when returned by the transcription provider.
- Transcript-derived heuristic signals; these are low-confidence heuristics, not AI understanding.
- Representative visual frames stored in private object storage, with short-lived authorized read URLs.
- Deterministic visual structure scan: scene-change candidates, black intervals and possible freeze intervals.
- Multimodal AI analysis: transcript plus up to six sampled frames, with structured, evidence-backed findings.

## AI analysis behavior
- AI calls require both a platform-level enable switch (UPLOAD_AI_ENABLED=true) and a separate user opt-in (consentToAiAnalysis=true).
- OPENAI_API_KEY must also be configured. Missing configuration results in a recorded skipped status; it does not fail technical media inspection.
- Initial provider adapter uses OpenAI Chat Completions with a configurable model (UPLOAD_AI_MODEL, default gpt-4.1-mini) and strict JSON-schema output.
- Findings are limited to hook, content clarity, storytelling, visual communication, CTA, audience fit and differentiation. Findings without transcript or sampled-frame evidence are discarded.
- Transcript quotations are bounded; visual timestamp references must align with sampled-frame timestamps. Model output is treated as untrusted and validated before persistence.
- AI outputs do not claim causal effects on retention or virality. No competitor comparison or channel-performance claim is made unless those datasets are separately supplied in a future phase.
- Prompt version, provider, model, token usage, estimated cost and completion status are persisted on the analysis record; each AI finding is labelled as AI-generated evidence.
- Estimated preflight cost guard is configurable through UPLOAD_AI_MAX_ESTIMATED_COST_USD and token-rate settings. It is an estimate, not a guaranteed billing ceiling; provider pricing and image-token accounting can vary. Review provider usage and billing independently.
- AI analysis is disabled by default. No AI call is made merely because the service is deployed.

## Configuration
- UPLOAD_AI_ENABLED=false by default.
- OPENAI_API_KEY enables the configured provider connection.
- UPLOAD_AI_MODEL selects the model.
- UPLOAD_AI_MAX_FRAMES limits frame count (hard-capped at six in this phase).
- UPLOAD_AI_MAX_ESTIMATED_COST_USD, UPLOAD_AI_INPUT_USD_PER_MILLION, and UPLOAD_AI_OUTPUT_USD_PER_MILLION configure the estimate guard.
- OPENAI_TRANSCRIPTION_MODEL controls the separate speech transcription step.

## Privacy and platform boundaries
- Basic upload analysis consent and AI interpretation consent are stored separately.
- AI requests send only the selected video’s transcript and a bounded set of sampled frames, plus title/description/tags and duration. The original video is not sent to the AI chat-completions endpoint.
- Source videos are deleted after a configurable retention window (default 24 hours after upload completion), once analysis reaches a terminal state. Sampled frame objects are deleted after a configurable derived-asset window (default 30 days after processing).
- A dedicated worker performs an immediate sweep at startup and repeats every 15 minutes. Abandoned unsubmitted uploads older than 24 hours are cancelled and their pending object is removed. Failed storage deletions remain eligible for retry and are logged.
- Retention covers source videos and sampled frame objects only. Transcript text, timestamped segments, findings and audit history remain in the database; account/workspace data deletion is a separate future workflow.
- Provider processing is subject to the configured provider's terms and data controls. Do not upload sensitive or third-party content without appropriate rights and consent.
- The extension scaffold still stores draft metadata locally only; end-to-end upload UI integration is a separate delivery item.
- The extension must never inspect unrelated pages, extract session cookies, or call undocumented YouTube Studio endpoints. YouTube integration remains based on official authorized APIs.
- All routes remain workspace-scoped and editor-authorized. No automatic publishing or modifications are performed.
