import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/create-app.js';
import { MAX_BODY_BYTES } from '../src/http/middleware.js';
import {
  FOREIGN_ORIGIN,
  ORIGIN,
  postRaw,
  request,
  setupTest,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await setupTest();
});
afterAll(() => ctx.close());

describe('app', () => {
  it('health', async () => {
    const res = await request(ctx, '/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
  });

  it('CORS: an allowed origin gets the headers', async () => {
    const res = await request(ctx, '/api/health', { origin: ORIGIN });
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);

    const preflight = await request(ctx, '/api/sync', {
      method: 'OPTIONS',
      origin: ORIGIN,
      headers: {
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(preflight.headers.get('access-control-allow-headers')?.toLowerCase()).toContain(
      'authorization',
    );
    expect(preflight.headers.get('cache-control')).toBe('no-store');
  });

  it('CORS: a foreign origin is not allowed', async () => {
    const res = await request(ctx, '/api/health', { origin: FOREIGN_ORIGIN });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();

    const preflight = await request(ctx, '/api/sync', {
      method: 'OPTIONS',
      origin: FOREIGN_ORIGIN,
      headers: { 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('unknown route → 404 JSON', async () => {
    const res = await request(ctx, '/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  it('oversized body → 413', async () => {
    const body = JSON.stringify({ username: 'x', password: 'y'.repeat(MAX_BODY_BYTES) });
    const res = await postRaw(ctx.app, '/api/auth/login', body);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'too_large' });
  });

  it('unexpected error → 500 without details but with no-store', async () => {
    const failing = createApp({
      db: {
        query: () => Promise.reject(new Error('secret details')),
        transaction: () => Promise.reject(new Error('secret details')),
      },
      config: { frontendOrigins: [ORIGIN] },
    });
    const silenceErrors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const body = JSON.stringify({ username: 'someone', password: 'whatever' });
      const res = await postRaw(failing, '/api/auth/login', body);
      expect(res.status).toBe(500);
      expect(await res.text()).toBe('{"error":"internal"}');
      expect(res.headers.get('cache-control')).toBe('no-store');
    } finally {
      silenceErrors.mockRestore();
    }
  });
});
