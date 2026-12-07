import { Injectable, Logger } from '@nestjs/common';

export const AI_PROMPT_VERSION = 'upload-video-v1';

export interface AiFrameInput {
  timestampSeconds: number;
  bytes: Buffer;
}

export interface AiFinding {
  category: 'HOOK' | 'CONTENT' | 'STORYTELLING' | 'VISUAL' | 'CALL_TO_ACTION' | 'AUDIENCE' | 'DIFFERENTIATION';
  title: string;
  explanation: string;
  recommendation: string;
  evidence: {
    transcriptQuote?: string;
    timestampsSeconds?: number[];
    visualObservation?: string;
  };
  confidence: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface AiVideoAnalysisResult {
  status: 'SKIPPED' | 'SUCCEEDED' | 'FAILED' | 'BUDGET_EXCEEDED';
  provider: string | null;
  model: string | null;
  promptVersion: string;
  findings: AiFinding[];
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCostUsd: number | null;
  reason?: string;
}

interface ProviderResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

const CATEGORIES = new Set<AiFinding['category']>([
  'HOOK', 'CONTENT', 'STORYTELLING', 'VISUAL', 'CALL_TO_ACTION', 'AUDIENCE', 'DIFFERENTIATION',
]);

@Injectable()
export class AiVideoAnalyzerService {
  private readonly logger = new Logger(AiVideoAnalyzerService.name);

  async analyze(input: {
    consented: boolean;
    title: string;
    description: string | null;
    tags: string[];
    durationSeconds: number | null;
    transcript: string | null;
    frames: AiFrameInput[];
  }): Promise<AiVideoAnalysisResult> {
    const apiKey = process.env.OPENAI_API_KEY;
    const model = process.env.UPLOAD_AI_MODEL || 'gpt-4.1-mini';
    const skipped = (reason: string, status: AiVideoAnalysisResult['status'] = 'SKIPPED'): AiVideoAnalysisResult => ({
      status, provider: null, model: null, promptVersion: AI_PROMPT_VERSION, findings: [],
      inputTokens: null, outputTokens: null, estimatedCostUsd: null, reason,
    });

    if (!input.consented) return skipped('The user did not opt in to AI analysis.');
    if (process.env.UPLOAD_AI_ENABLED !== 'true') return skipped('AI analysis is disabled. Set UPLOAD_AI_ENABLED=true to enable it.');
    if (!apiKey) return skipped('OPENAI_API_KEY is not configured.');
    if (!input.transcript?.trim() && input.frames.length === 0) return skipped('No transcript or representative frames are available.');

    const maxFrames = Math.max(1, Math.min(6, Number(process.env.UPLOAD_AI_MAX_FRAMES || 6)));
    const frames = input.frames.slice(0, maxFrames);
    const transcript = (input.transcript || '').slice(0, 24_000);
    const inputRate = this.rate(process.env.UPLOAD_AI_INPUT_USD_PER_MILLION, 0.4);
    const outputRate = this.rate(process.env.UPLOAD_AI_OUTPUT_USD_PER_MILLION, 1.6);
    const estimatedInputTokens = Math.ceil(transcript.length / 3.5) + frames.length * 1_500 + 1_500;
    const maxOutputTokens = 1_800;
    const estimatedCost = (estimatedInputTokens * inputRate + maxOutputTokens * outputRate) / 1_000_000;
    const maxCost = Math.max(0, Number(process.env.UPLOAD_AI_MAX_ESTIMATED_COST_USD || 0.1));
    if (!Number.isFinite(maxCost) || estimatedCost > maxCost) {
      return { ...skipped('Estimated request cost exceeds UPLOAD_AI_MAX_ESTIMATED_COST_USD.', 'BUDGET_EXCEEDED'), estimatedCostUsd: estimatedCost };
    }

    const content: Array<Record<string, unknown>> = [{
      type: 'text',
      text: [
        'Analyze this creator video for useful, evidence-backed publishing improvements.',
        'Return only observations supported by the transcript or supplied frames. Do not invent dialogue, events, audience metrics, performance outcomes, or competitor comparisons.',
        'Do not claim that a feature causes retention or virality. Treat visual observations as limited to the sampled frames.',
        'If evidence is weak, omit the finding or use LOW confidence. Provide 3 to 8 concise findings where evidence allows.',
        'For transcript evidence, quote a short exact excerpt. For visual evidence, identify the supplied frame timestamp. Never fabricate timestamps.',
        'Evaluate opening hook, topic clarity, narrative/story structure, visual communication, CTA, audience fit, and differentiation only where supported.',
        `Video title: ${input.title.slice(0, 200)}`,
        `Description: ${(input.description || '').slice(0, 2_000)}`,
        `Creator tags: ${input.tags.slice(0, 20).join(', ')}`,
        `Duration seconds: ${input.durationSeconds ?? 'unknown'}`,
        `Transcript (may be empty):\n${transcript || '[No transcript available]'}`,
        'No channel analytics or competitor dataset is supplied in this request.',
      ].join('\n\n'),
    }];
    for (const frame of frames) {
      content.push({
        type: 'image_url',
        image_url: { url: `data:image/jpeg;base64,${frame.bytes.toString('base64')}`, detail: 'low' },
      });
      content.push({ type: 'text', text: `The preceding image is a sampled video frame at approximately ${frame.timestampSeconds.toFixed(2)} seconds.` });
    }

    const schema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        findings: {
          type: 'array', maxItems: 8,
          items: {
            type: 'object', additionalProperties: false,
            properties: {
              category: { type: 'string', enum: [...CATEGORIES] },
              title: { type: 'string' },
              explanation: { type: 'string' },
              recommendation: { type: 'string' },
              evidence: {
                type: 'object', additionalProperties: false,
                properties: {
                  transcriptQuote: { type: ['string', 'null'] },
                  timestampsSeconds: { type: ['array', 'null'], items: { type: 'number' }, maxItems: 4 },
                  visualObservation: { type: ['string', 'null'] },
                },
                required: ['transcriptQuote', 'timestampsSeconds', 'visualObservation'],
              },
              confidence: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH'] },
            },
            required: ['category', 'title', 'explanation', 'recommendation', 'evidence', 'confidence'],
          },
        },
      },
      required: ['findings'],
    };

    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: maxOutputTokens,
          response_format: { type: 'json_schema', json_schema: { name: 'hookd_video_insights', strict: true, schema } },
          messages: [{ role: 'user', content }],
        }),
        signal: AbortSignal.timeout(90_000),
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 400);
        throw new Error(`AI provider returned HTTP ${response.status}: ${detail}`);
      }
      const payload = await response.json() as ProviderResponse;
      const raw = payload.choices?.[0]?.message?.content;
      if (!raw) throw new Error('AI provider returned no structured content');
      const parsed = JSON.parse(raw) as { findings?: unknown };
      const findings = this.validateFindings(parsed.findings, input.durationSeconds, frames.map(frame => frame.timestampSeconds));
      const inputTokens = Number.isInteger(payload.usage?.prompt_tokens) ? payload.usage!.prompt_tokens! : null;
      const outputTokens = Number.isInteger(payload.usage?.completion_tokens) ? payload.usage!.completion_tokens! : null;
      const actualCost = inputTokens !== null && outputTokens !== null
        ? (inputTokens * inputRate + outputTokens * outputRate) / 1_000_000
        : estimatedCost;
      if (actualCost > maxCost) this.logger.warn(`AI request usage exceeded its estimate for configured cap: $${actualCost.toFixed(6)}`);
      return {
        status: 'SUCCEEDED', provider: 'openai', model, promptVersion: AI_PROMPT_VERSION,
        findings, inputTokens, outputTokens, estimatedCostUsd: Number(actualCost.toFixed(8)),
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message.slice(0, 500) : 'AI analysis failed';
      this.logger.warn(reason);
      return { ...skipped(reason, 'FAILED'), provider: 'openai', model };
    }
  }

  private rate(value: string | undefined, fallback: number): number {
    const parsed = value === undefined ? fallback : Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  }

  private validateFindings(raw: unknown, durationSeconds: number | null, frameTimestamps: number[]): AiFinding[] {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 8).flatMap((item): AiFinding[] => {
      if (!item || typeof item !== 'object') return [];
      const value = item as Record<string, unknown>;
      if (typeof value.category !== 'string' || !CATEGORIES.has(value.category as AiFinding['category'])) return [];
      if (typeof value.title !== 'string' || typeof value.explanation !== 'string' || typeof value.recommendation !== 'string') return [];
      if (!['LOW', 'MEDIUM', 'HIGH'].includes(String(value.confidence))) return [];
      const rawEvidence = value.evidence && typeof value.evidence === 'object' ? value.evidence as Record<string, unknown> : {};
      const evidence: AiFinding['evidence'] = {};
      if (typeof rawEvidence.transcriptQuote === 'string') evidence.transcriptQuote = rawEvidence.transcriptQuote.slice(0, 400);
      if (typeof rawEvidence.visualObservation === 'string') evidence.visualObservation = rawEvidence.visualObservation.slice(0, 500);
      if (Array.isArray(rawEvidence.timestampsSeconds)) {
        evidence.timestampsSeconds = rawEvidence.timestampsSeconds
          .filter((time): time is number => typeof time === 'number' && Number.isFinite(time) && time >= 0 && (durationSeconds === null || time <= durationSeconds))
          .filter(time => frameTimestamps.some(frameTime => Math.abs(frameTime - time) <= 2))
          .slice(0, 4);
      }
      if (!evidence.transcriptQuote && !evidence.visualObservation && !evidence.timestampsSeconds?.length) return [];
      return [{
        category: value.category as AiFinding['category'],
        title: value.title.slice(0, 180),
        explanation: value.explanation.slice(0, 2_000),
        recommendation: value.recommendation.slice(0, 2_000),
        evidence,
        confidence: value.confidence as AiFinding['confidence'],
      }];
    });
  }
}
