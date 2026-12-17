# Upload Intelligence — AI engine phase

## Product workflow
1. A creator explicitly selects a local video in the Hookd extension.
2. The extension previews file name, format and size; it does not read or transmit a file until the creator confirms.
3. Hookd records consent for basic media analysis. AI-powered interpretation has a separate optional consent.
4. The creator-authorized asset is temporarily staged in private object storage through a short-lived, scoped upload URL solely to bridge upload and worker processing.
5. The worker verifies the staged object, processes it in a private ephemeral working directory, extracts local-only representative frames, detects deterministic visual-structure signals, and—only with explicit AI-processing consent—requests external transcription and/or multimodal AI interpretation.
6. Hookd returns workspace-scoped findings with evidence, confidence, recommendations and AI usage metadata. The creator remains in control of publishing.

## Implemented analysis layers
- Technical media profile: dimensions, codec, duration and audio presence.
- Optional speech transcription: OpenAI transcription endpoint only when AI-processing consent is recorded and provider configuration is present; otherwise skipped.
- Timestamped transcript segments when returned by the transcription provider.
- Transcript-derived heuristic signals; these are low-confidence heuristics, not AI understanding.
- Representative visual frames are generated in the worker's temporary directory and used only during analysis; image bytes and frame references are not persisted.
- Deterministic visual structure scan: scene-change candidates, black intervals and possible freeze intervals.
- Multimodal AI analysis: transcript plus up to six sampled frames, with structured, evidence-backed findings.

## AI analysis behavior
- External AI processing (including transcription) requires the user's separate opt-in (consentToAiAnalysis=true). Multimodal interpretation additionally requires the platform-level UPLOAD_AI_ENABLED=true switch.
- OPENAI_API_KEY must also be configured. Missing configuration results in a recorded skipped status; it does not fail technical media inspection.
- Initial provider adapter uses OpenAI Chat Completions with a configurable model (UPLOAD_AI_MODEL, default gpt-4.1-mini) and strict JSON-schema output.
- Findings are limited to hook, content clarity, storytelling, visual communication, CTA, audience fit and differentiation. Findings without transcript or sampled-frame evidence are discarded.
- Transcript quotations are bounded; visual timestamp references must align with sampled-frame timestamps. Model output is treated as untrusted and validated before persistence.
- AI outputs do not claim causal effects on retention or virality. No competitor comparison or channel-performance claim is made unless those datasets are separately supplied in a future phase.
- Prompt version, provider, model, token usage, estimated cost and completion status are persisted on the analysis record; each AI finding is labelled as AI-generated evidence.
- Estimated preflight cost guard is configurable through UPLOAD_AI_MAX_ESTIMATED_COST_USD and token-rate settings. It is an estimate, not a guaranteed billing ceiling; provider pricing and image-token accounting can vary. Review provider usage and billing independently.
- Multimodal AI analysis is disabled by default. External transcription and multimodal AI processing are both skipped unless the user explicitly opts in; multimodal AI also requires the platform enable switch.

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
- The source video is staged only until worker processing finishes and is deleted immediately in the worker's finalization path, on both success and failure. If immediate deletion fails, the retention worker retries cleanup and retains the storage key only as deletion-retry metadata. Sampled frames exist only in the worker's temporary directory and are removed with that directory.
- A dedicated worker performs an immediate sweep at startup and repeats every 15 minutes. Abandoned unsubmitted uploads older than 24 hours are cancelled and their pending object is removed. Queued or analyzing jobs that remain stale for six hours are failed and their staged source objects are purged. The sweep also purges legacy source-video and extracted-frame objects from earlier versions, irrespective of their former retention deadlines. Failed storage deletions remain eligible for retry and are logged.
- Only structured findings, technical metadata and consented text-derived analysis are retained. Transcript text and timestamped segments remain in the database under the existing workspace access controls; media bytes (video, audio and frames) are not retained. Account/workspace data deletion is a separate future workflow.
- Provider processing is subject to the configured provider's terms and data controls. Do not upload sensitive or third-party content without appropriate rights and consent.
- The extension scaffold still stores draft metadata locally only; end-to-end upload UI integration is a separate delivery item.
- The extension must never inspect unrelated pages, extract session cookies, or call undocumented YouTube Studio endpoints. YouTube integration remains based on official authorized APIs.
- All routes remain workspace-scoped and editor-authorized. No automatic publishing or modifications are performed.
