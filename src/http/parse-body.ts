import type { Context } from 'hono';
import type { z } from 'zod';

export async function parseBody<T>(c: Context, schema: z.ZodType<T>): Promise<T | null> {
  const json = await readJson(c);
  const result = schema.safeParse(json);
  return result.success ? result.data : null;
}

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}
