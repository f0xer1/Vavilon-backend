import { z } from 'zod';
import type { StructuredPrompt } from './prompt.js';

export const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const MODEL_TIMEOUT_MS = 8000;

export interface ChatModel {
  id: string;
  reasoning: Record<string, string | boolean>;
}

export const GROQ_MODELS: ChatModel[] = [
  { id: 'openai/gpt-oss-120b', reasoning: { reasoning_effort: 'low', include_reasoning: false } },
  { id: 'qwen/qwen3.8-27b', reasoning: { reasoning_effort: 'none' } },
  { id: 'openai/gpt-oss-20b', reasoning: { reasoning_effort: 'low', include_reasoning: false } },
];

export type Complete = (model: ChatModel, prompt: StructuredPrompt) => Promise<unknown>;

const CompletionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
});

export class ModelCallError extends Error {}

export function groqCompleter(apiKey: string, fetchFn: typeof fetch = fetch): Complete {
  return async (model, prompt) => {
    const response = await fetchFn(GROQ_CHAT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(chatBody(model, prompt)),
      signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
    });
    if (!response.ok) throw new ModelCallError(`${model.id} answered ${response.status}`);
    const completion = CompletionSchema.parse(await response.json());
    return JSON.parse(completion.choices[0]?.message.content ?? '');
  };
}

export function chatBody(model: ChatModel, prompt: StructuredPrompt) {
  return {
    model: model.id,
    temperature: 0,
    ...model.reasoning,
    response_format: {
      type: 'json_schema',
      json_schema: { name: prompt.schemaName, strict: true, schema: prompt.schema },
    },
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
  };
}
