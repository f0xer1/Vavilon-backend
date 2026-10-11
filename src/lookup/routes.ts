import { Hono } from 'hono';
import { requireAuth } from '../auth/middleware.js';
import { errors } from '../http/errors.js';
import { parseBody } from '../http/parse-body.js';
import type { AppDeps, AppEnv } from '../types.js';
import { firstValidAnswer } from './ask.js';
import { type Complete, GROQ_MODELS } from './groq.js';
import { sentencePrompt, wordPrompt } from './prompt.js';
import {
  type LookupRequest,
  LookupRequestSchema,
  SentenceInfoSchema,
  WordInfoSchema,
} from './schema.js';
import { findLookup, lookupKey, reserveModelCall, saveLookup } from './store.js';

function askModels(complete: Complete, request: LookupRequest) {
  const { word } = request;
  return word
    ? firstValidAnswer(complete, GROQ_MODELS, wordPrompt({ ...request, word }), WordInfoSchema)
    : firstValidAnswer(complete, GROQ_MODELS, sentencePrompt(request), SentenceInfoSchema);
}

export function lookupRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  app.use('*', requireAuth(deps));

  app.post('/', async (c) => {
    const request = await parseBody(c, LookupRequestSchema);
    if (!request) return c.json(errors.badRequest, 400);

    const key = lookupKey(request);
    const cached = await findLookup(deps.db, key);
    if (cached) return c.json(cached);

    if (!deps.complete) return c.json(errors.unavailable, 503);
    const time = deps.now();
    if (!(await reserveModelCall(deps.db, c.get('auth').userId, time))) {
      return c.json(errors.rateLimited, 429);
    }

    const answer = await askModels(deps.complete, request);
    if (!answer) return c.json(errors.unavailable, 503);
    await saveLookup(deps.db, key, answer, time);
    return c.json(answer.result);
  });

  return app;
}
