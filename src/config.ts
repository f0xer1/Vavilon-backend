import { existsSync } from 'node:fs';
import { z } from 'zod';

export interface Config {
  databaseUrl: string;
  frontendOrigins: string[];
  groqApiKey: string | null;
}

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is not set'),
  FRONTEND_ORIGINS: z.string().min(1, 'FRONTEND_ORIGINS is not set'),
  GROQ_API_KEY: z.string().optional(),
});

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid environment variables: ${z.prettifyError(parsed.error)}`);
  }
  return {
    databaseUrl: parsed.data.DATABASE_URL,
    frontendOrigins: parseOrigins(parsed.data.FRONTEND_ORIGINS),
    groqApiKey: parsed.data.GROQ_API_KEY?.trim() || null,
  };
}

export function parseOrigins(commaSeparated: string): string[] {
  const origins = commaSeparated
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of origins) {
    if (!isExactOrigin(origin)) {
      throw new Error(`Invalid origin in FRONTEND_ORIGINS: "${origin}"`);
    }
  }
  return origins;
}

function isExactOrigin(value: string): boolean {
  return URL.canParse(value) && new URL(value).origin === value;
}

export function loadDotEnvIfPresent(): void {
  if (existsSync('.env')) process.loadEnvFile('.env');
}
