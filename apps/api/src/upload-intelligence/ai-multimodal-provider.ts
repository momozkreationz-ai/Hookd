import { Injectable } from '@nestjs/common';

export interface AiMultimodalProvider {
  complete(input: {
    apiKey: string;
    model: string;
    systemPrompt: string;
    maxOutputTokens: number;
    schema: Record<string, unknown>;
    content: Array<Record<string, unknown>>;
  }): Promise<{ output: unknown; inputTokens: number | null; outputTokens: number | null }>;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** OpenAI-specific transport adapter; analysis policy and validation stay provider-independent. */
@Injectable()
export class OpenAiMultimodalProvider implements AiMultimodalProvider {
  async complete(input: {
    apiKey: string;
    model: string;
    systemPrompt: string;
    maxOutputTokens: number;
    schema: Record<string, unknown>;
    content: Array<Record<string, unknown>>;
  }) {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${input.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: input.model,
        temperature: 0.2,
        max_tokens: input.maxOutputTokens,
        response_format: { type: 'json_schema', json_schema: { name: 'hookd_video_insights', strict: true, schema: input.schema } },
        messages: [{ role: 'system', content: input.systemPrompt }, { role: 'user', content: input.content }],
      }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 400);
      throw new Error(`AI provider returned HTTP ${response.status}: ${detail}`);
    }
    const payload = await response.json() as ChatCompletionResponse;
    const raw = payload.choices?.[0]?.message?.content;
    if (!raw) throw new Error('AI provider returned no structured content');
    return {
      output: JSON.parse(raw) as unknown,
      inputTokens: Number.isInteger(payload.usage?.prompt_tokens) ? payload.usage!.prompt_tokens! : null,
      outputTokens: Number.isInteger(payload.usage?.completion_tokens) ? payload.usage!.completion_tokens! : null,
    };
  }
}
