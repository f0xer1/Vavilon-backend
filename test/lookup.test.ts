import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type ChatModel,
  chatBody,
  GROQ_CHAT_URL,
  GROQ_MODELS,
  groqCompleter,
} from '../src/lookup/groq.js';
import type { StructuredPrompt } from '../src/lookup/prompt.js';
import { DAILY_MODEL_CALLS } from '../src/lookup/store.js';
import {
  createUser,
  login,
  request,
  setupTest,
  TEST_PASSWORDS,
  type TestContext,
} from './helpers.js';

const SENTENCE = 'Smok mieszkał w jamie pod Wawelem.';
const WORD = { text: 'mieszkał', start: 5 };

const WORD_INFO = {
  lemma: 'mieszkać',
  lemmaTranslation: 'жити',
  inContext: 'жив',
  grammar: 'дієслово, минулий час, 3 ос. одн., ч. р.',
  phrase: '',
  phraseTranslation: '',
};

type Reply = unknown | Error;

const calls: { model: string; prompt: StructuredPrompt }[] = [];
let replies: Reply[] = [];

async function fakeComplete(model: ChatModel, prompt: StructuredPrompt): Promise<unknown> {
  calls.push({ model: model.id, prompt });
  const reply = replies.shift() ?? WORD_INFO;
  if (reply instanceof Error) throw reply;
  return reply;
}

let ctx: TestContext;
let token: string;

beforeAll(async () => {
  ctx = await setupTest({ complete: fakeComplete });
});
beforeEach(async () => {
  await ctx.reset();
  calls.length = 0;
  replies = [];
  await createUser(ctx.db, 'me', TEST_PASSWORDS.owner);
  token = (await login(ctx, 'me', TEST_PASSWORDS.owner)).token;
});
afterAll(() => ctx.close());

function lookup(body: unknown, auth = token) {
  return request(ctx, '/api/lookup', { body, token: auth });
}

const wordRequest = { lang: 'pl', target: 'uk', sentence: SENTENCE, word: WORD };

describe('lookup', () => {
  it('requires a token', async () => {
    expect((await lookup(wordRequest, '')).status).toBe(401);
  });

  it('rejects a word that is not at the given position, unknown languages and long input', async () => {
    const invalid = [
      { ...wordRequest, word: { text: 'mieszkał', start: 0 } },
      { ...wordRequest, target: 'de' },
      { ...wordRequest, sentence: 'x'.repeat(601), word: null },
      { ...wordRequest, extra: true },
    ];
    for (const body of invalid) {
      expect((await lookup(body)).status).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });

  it('describes a word with the first model and caches the answer', async () => {
    const first = await lookup(wordRequest);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual(WORD_INFO);
    expect(calls.map((call) => call.model)).toEqual([GROQ_MODELS[0]?.id]);
    expect(calls[0]?.prompt.system).toContain('Ukrainian');
    expect(calls[0]?.prompt.user).toContain('Word: mieszkał');

    const again = await lookup(wordRequest);
    expect(await again.json()).toEqual(WORD_INFO);
    expect(calls).toHaveLength(1);
  });

  it('caches per target language', async () => {
    await lookup(wordRequest);
    await lookup({ ...wordRequest, target: 'en' });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.prompt.system).toContain('English');
  });

  it('asks for a plain explanation when the target is the language of the text', async () => {
    await lookup({ ...wordRequest, target: 'pl' });
    expect(calls[0]?.prompt.system).toContain('simple Polish, explaining instead of translating');
  });

  it('falls back to the next model when one fails', async () => {
    replies = [new Error('429'), WORD_INFO];
    const res = await lookup(wordRequest);
    expect(res.status).toBe(200);
    expect(calls.map((call) => call.model)).toEqual(GROQ_MODELS.map((model) => model.id));
  });

  it('falls back to the next model when one answers off-schema', async () => {
    replies = [{ lemma: '' }, WORD_INFO];
    expect((await lookup(wordRequest)).status).toBe(200);
    expect(calls).toHaveLength(2);
  });

  it('answers 503 and caches nothing when every model fails', async () => {
    replies = GROQ_MODELS.map(() => new Error('down'));
    expect((await lookup(wordRequest)).status).toBe(503);
    replies = [];
    expect((await lookup(wordRequest)).status).toBe(200);
  });

  it('translates a whole sentence', async () => {
    replies = [{ translation: 'Дракон жив у печері під Вавелем.' }];
    const res = await lookup({ ...wordRequest, word: null });
    expect(await res.json()).toEqual({ translation: 'Дракон жив у печері під Вавелем.' });
    expect(calls[0]?.prompt.schemaName).toBe('sentence_lookup');
  });

  it('limits model calls per day but not cached answers', async () => {
    await ctx.db.query(
      "insert into lookup_usage (user_id, day, model_calls) select id, '2026-10-09', $1 from users",
      [DAILY_MODEL_CALLS - 1],
    );
    expect((await lookup(wordRequest)).status).toBe(200);
    expect((await lookup({ ...wordRequest, target: 'en' })).status).toBe(429);
    expect((await lookup(wordRequest)).status).toBe(200);

    ctx.clock.advance(24 * 60 * 60 * 1000);
    expect((await lookup({ ...wordRequest, target: 'en' })).status).toBe(200);
  });
});

describe('lookup without a model key', () => {
  let offline: TestContext;
  beforeAll(async () => {
    offline = await setupTest();
    await createUser(offline.db, 'me', TEST_PASSWORDS.owner);
  });
  afterAll(() => offline.close());

  it('answers 503', async () => {
    const { token: offlineToken } = await login(offline, 'me', TEST_PASSWORDS.owner);
    const res = await request(offline, '/api/lookup', { body: wordRequest, token: offlineToken });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'unavailable' });
  });
});

describe('groq completer', () => {
  const prompt: StructuredPrompt = {
    system: 'system',
    user: 'user',
    schemaName: 'word_lookup',
    schema: { type: 'object' },
  };
  const model = GROQ_MODELS[0] as ChatModel;

  it('sends a strict JSON-schema chat request with the key only in the header', async () => {
    const sent: { url: string; init: RequestInit }[] = [];
    const fetchFn = async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), init: init ?? {} });
      return Response.json({ choices: [{ message: { content: JSON.stringify(WORD_INFO) } }] });
    };
    const complete = groqCompleter('test-key', fetchFn as typeof fetch);

    expect(await complete(model, prompt)).toEqual(WORD_INFO);
    expect(sent[0]?.url).toBe(GROQ_CHAT_URL);
    expect(new Headers(sent[0]?.init.headers).get('authorization')).toBe('Bearer test-key');
    const body = JSON.parse(String(sent[0]?.init.body));
    expect(body).toEqual(chatBody(model, prompt));
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.temperature).toBe(0);
    expect(JSON.stringify(body)).not.toContain('test-key');
  });

  it('turns an error status into a failure', async () => {
    const fetchFn = async () => new Response('{}', { status: 429 });
    const complete = groqCompleter('test-key', fetchFn as typeof fetch);
    await expect(complete(model, prompt)).rejects.toThrow('429');
  });
});
