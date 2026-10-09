import { describe, expect, it } from 'vitest';
import { dummyPasswordHash, hashPassword, verifyPassword } from '../src/auth/password.js';
import { FAST_SCRYPT_PARAMS, TEST_PASSWORDS } from './helpers.js';

const { owner, wrong } = TEST_PASSWORDS;

describe('password', () => {
  it('hashes and verifies a password', async () => {
    const hash = await hashPassword(owner, FAST_SCRYPT_PARAMS);
    expect(hash).toMatch(/^scrypt\$1024\$8\$1\$[\w-]{22}\$[\w-]{43}$/);
    expect(await verifyPassword(owner, hash)).toBe(true);
    expect(await verifyPassword(wrong, hash)).toBe(false);
  });

  it('the same password gives different hashes (salt)', async () => {
    expect(await hashPassword(owner, FAST_SCRYPT_PARAMS)).not.toBe(
      await hashPassword(owner, FAST_SCRYPT_PARAMS),
    );
  });

  it('uses OWASP parameters by default', async () => {
    const hash = await hashPassword(owner);
    expect(hash.startsWith('scrypt$131072$8$1$')).toBe(true);
    expect(await verifyPassword(owner, hash)).toBe(true);
  });

  it('a malformed hash never matches', async () => {
    expect(await verifyPassword(owner, 'garbage')).toBe(false);
    expect(await verifyPassword(owner, 'scrypt$0$8$1$AA$AA')).toBe(false);
    expect(await verifyPassword(owner, 'scrypt$1024$8$1$AA$AA$extra')).toBe(false);
  });

  it('the dummy hash is random, computed once and matches no password', async () => {
    const first = await dummyPasswordHash();
    expect(await dummyPasswordHash()).toBe(first);
    expect(first.startsWith('scrypt$131072$8$1$')).toBe(true);
    expect(await verifyPassword(owner, first)).toBe(false);
  });
});
