import { randomBytes, type ScryptOptions, scrypt, timingSafeEqual } from 'node:crypto';

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

export const OWASP_SCRYPT_PARAMS: ScryptParams = { N: 2 ** 17, r: 8, p: 1 };

const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const HASH_PREFIX = 'scrypt';

export async function hashPassword(
  password: string,
  params: ScryptParams = OWASP_SCRYPT_PARAMS,
): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await deriveKey(password, salt, params);
  return [
    HASH_PREFIX,
    params.N,
    params.r,
    params.p,
    salt.toString('base64url'),
    key.toString('base64url'),
  ].join('$');
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const stored = parseStoredHash(storedHash);
  if (!stored) return false;
  const actual = await deriveKey(password, stored.salt, stored.params);
  return stored.key.length === actual.length && timingSafeEqual(stored.key, actual);
}

let dummyHash: Promise<string> | undefined;

export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(32).toString('base64url'));
  return dummyHash;
}

export function warmUpDummyPasswordHash(): void {
  void dummyPasswordHash();
}

export async function runDummyPasswordCheck(password: string): Promise<void> {
  await verifyPassword(password, await dummyPasswordHash());
}

interface StoredHash {
  params: ScryptParams;
  salt: Buffer;
  key: Buffer;
}

function parseStoredHash(storedHash: string): StoredHash | null {
  const [prefix, n, r, p, salt, key, ...rest] = storedHash.split('$');
  if (prefix !== HASH_PREFIX || salt === undefined || key === undefined || rest.length > 0) {
    return null;
  }
  const params = { N: Number(n), r: Number(r), p: Number(p) };
  const validParams = Object.values(params).every((value) => Number.isInteger(value) && value > 0);
  if (!validParams) return null;
  return {
    params,
    salt: Buffer.from(salt, 'base64url'),
    key: Buffer.from(key, 'base64url'),
  };
}

function deriveKey(password: string, salt: Buffer, params: ScryptParams): Promise<Buffer> {
  const options: ScryptOptions = { ...params, maxmem: scryptMemoryLimit(params) };
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function scryptMemoryLimit(params: ScryptParams): number {
  const requiredBytes = 128 * params.N * params.r;
  return 2 * requiredBytes;
}
