import { existsSync } from 'node:fs';
import { z } from 'zod';

export interface Config {
  databaseUrl: string;
  frontendOrigins: string[];
}

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL не задано'),
  FRONTEND_ORIGINS: z.string().min(1, 'FRONTEND_ORIGINS не задано'),
});

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Некоректні змінні середовища: ${z.prettifyError(parsed.error)}`);
  }
  return {
    databaseUrl: parsed.data.DATABASE_URL,
    frontendOrigins: parseOrigins(parsed.data.FRONTEND_ORIGINS),
  };
}

export function parseOrigins(commaSeparated: string): string[] {
  const origins = commaSeparated
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of origins) {
    if (!isExactOrigin(origin)) {
      throw new Error(`Некоректний origin у FRONTEND_ORIGINS: "${origin}"`);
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
