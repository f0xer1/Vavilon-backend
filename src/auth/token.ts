import { createHash, randomBytes } from 'node:crypto';

const DAY_MS = 24 * 60 * 60 * 1000;

export const SESSION_TTL_MS = 90 * DAY_MS;
export const SESSION_REFRESH_INTERVAL_MS = DAY_MS;

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const BEARER_PATTERN = /^Bearer (\S+)$/;

export function generateToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function readBearerToken(authorizationHeader: string | undefined): string | null {
  const token = authorizationHeader?.match(BEARER_PATTERN)?.[1];
  return token && TOKEN_PATTERN.test(token) ? token : null;
}
