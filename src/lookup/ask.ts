import type { z } from 'zod';
import type { ChatModel, Complete } from './groq.js';
import type { StructuredPrompt } from './prompt.js';

export interface ModelAnswer<T> {
  result: T;
  model: string;
}

export async function firstValidAnswer<T>(
  complete: Complete,
  models: ChatModel[],
  prompt: StructuredPrompt,
  schema: z.ZodType<T>,
): Promise<ModelAnswer<T> | null> {
  for (const model of models) {
    const answer = await tryModel(complete, model, prompt, schema);
    if (answer) return answer;
  }
  return null;
}

async function tryModel<T>(
  complete: Complete,
  model: ChatModel,
  prompt: StructuredPrompt,
  schema: z.ZodType<T>,
): Promise<ModelAnswer<T> | null> {
  try {
    const parsed = schema.safeParse(await complete(model, prompt));
    if (parsed.success) return { result: parsed.data, model: model.id };
    console.warn(`[lookup] ${model.id} returned an invalid answer`);
  } catch (error) {
    console.warn(`[lookup] ${model.id} failed: ${describeFailure(error)}`);
  }
  return null;
}

function describeFailure(error: unknown): string {
  if (error instanceof Error && error.name === 'TimeoutError') return 'timeout';
  if (error instanceof SyntaxError) return 'not JSON';
  return error instanceof Error ? error.message : 'unknown error';
}
