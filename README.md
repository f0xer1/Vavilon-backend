# Vavilon — backend

API for Vavilon: sign-in for a single user and data sync between devices.
All spaced-repetition logic lives on the client; the server is a plain record store (`records`) with a sync cursor.

Stack: Hono on Vercel Functions, Neon Postgres (HTTP driver), zod, TypeScript 7, Biome, Vitest + PGlite.

## Running locally

Requires Node.js 22+. Without `DATABASE_URL` everything runs on a local PGlite (Postgres in WASM) in `.data/pglite` — no Docker and no accounts needed.

```bash
npm install
npm run migrate        # creates the local database
npm run user:create    # username and password are entered in the terminal
npm run dev            # http://localhost:8787
```

PGlite can be opened by one process only, so run `migrate` and `user:*` while the dev server is stopped.
To reset the local database: stop the server and delete `.data/`.

## Environment variables

Locally they can go into `.env` (see `.env.example`).

| Variable | Description |
|---|---|
| `DATABASE_URL` | Neon connection string (Dashboard → Connect). Without it, the local PGlite is used. |
| `FRONTEND_ORIGINS` | Comma-separated frontend origins, e.g. `https://<frontend>.vercel.app`. Only they may send requests (CORS). Defaults to `http://localhost:5173` locally. |
| `GROQ_API_KEY` | Optional. Key of a free [Groq](https://console.groq.com) account for word lookup in books. Without it `/api/lookup` answers `503`. Keep the account without a payment method, so going over the free limits returns errors instead of bills. |

## Migrations

SQL files in `migrations/` are applied in alphabetical order, each in its own transaction; applied ones are recorded in the `_migrations` table.

```bash
npm run migrate    # with DATABASE_URL into Neon, without it into the local PGlite
```

For migrations in Neon prefer the direct (not `-pooler`) connection.

## User

There is no registration. The user is created from the console only; the password is entered hidden, at least 12 characters.

```bash
npm run user:create            # or: npm run user:create -- <username>
npm run user:password          # new password; clears the lockout and ends all sessions
```

Without a terminal (e.g. in a script) the username and password are read from stdin line by line: username, password, password again.

## Deploy (Vercel + Neon)

1. **Neon**: create a project and copy the connection string.
2. Locally with `DATABASE_URL` in `.env`: `npm run migrate`, then `npm run user:create`.
3. **Vercel**: import the repository. Hono is detected automatically, no `vercel.json` needed.
4. Vercel → Settings → Environment Variables: `DATABASE_URL`, `FRONTEND_ORIGINS`, optionally `GROQ_API_KEY` (mark it Sensitive). Never give it a `VITE_` prefix or put it in the frontend project.
5. Vercel → Settings → Functions → Function Region: the region closest to the Neon project.
6. Check: `curl https://<backend>.vercel.app/api/health` → `{"ok":true}`.

Vercel takes the first of `app`, `index`, `server` (in the root, then in `src/`) whose source imports `hono` as the entry point. That's why the app factory lives in `src/create-app.ts` and `src/index.ts` imports the `Hono` type. Vercel compiles TypeScript through a temporary `tsconfig.json` that extends ours, so `typeRoots` is set explicitly.

### Separate least-privilege role (optional)

To keep the app from altering the schema, create a separate role in Neon (SQL Editor, as the database owner) and use its connection string in Vercel. Run migrations as the owner.

```sql
create role vavilon_app with login password '<long random password>';
grant usage on schema public to vavilon_app;
grant select, insert, update, delete on users, sessions, records, login_lockout, lookups, lookup_usage to vavilon_app;
grant usage, select on sequence records_version_seq to vavilon_app;
```

A password can be generated with `openssl rand -base64 32`. After migrations that add tables, grant privileges on them too.

## API

Everything except `/api/health` and `/api/auth/login` requires the `Authorization: Bearer <token>` header.

| Method and path | Body | Response |
|---|---|---|
| `GET /api/health` | — | `200 { ok: true }` |
| `POST /api/auth/login` | `{ username, password }` | `200 { token, username, expiresAt }` or `401 { error: "invalid_credentials" }` |
| `GET /api/auth/me` | — | `200 { username }` |
| `POST /api/auth/logout` | — | `204` |
| `POST /api/auth/logout-all` | — | `204` |
| `POST /api/sync` | `{ cursor: string \| null, changes: SyncRecord[] }` (≤ 500) | `200 { cursor, changes: SyncRecord[], hasMore }` (≤ 1000) |
| `POST /api/lookup` | `{ lang, target, sentence, word: { text, start } \| null }` | word: `200 { lemma, lemmaTranslation, inContext, grammar, phrase, phraseTranslation }`; sentence: `200 { translation }` |

`expiresAt` is milliseconds since the epoch.

```ts
type SyncRecord = {
  collection: 'courses' | 'blocks' | 'items' | 'events' | 'settings' | 'reading';
  id: string;
  updatedAt: number;
  deletedAt: number | null;
  data: Record<string, unknown>;
};
```

- `id` is 1..64 characters, `updatedAt` / `deletedAt` are integer milliseconds, `data` is up to 100 KB of JSON.
- The server writes the changes in one transaction (with a per-user lock): a record is updated only if the incoming `updatedAt` is greater than the stored one; of several versions of one record in a batch, the newest wins.
- It then returns all records changed after `cursor` in ascending order. If there is nothing new, the same `cursor` comes back. `hasMore: true` means ask again right away with the new `cursor`.
- Retrying a request is safe.

### Word lookup

Books are read in the app; tapping a word or asking for a sentence translation calls `POST /api/lookup`.

- `lang` is the language of the text, `target` the language of the answer (`pl`, `uk` or `en`; when they are equal the answer is a plain explanation in that language). `word.start` is the character offset of `word.text` in `sentence`; the sentence is at most 600 characters, the word at most 60.
- The server asks free Groq models in order (`openai/gpt-oss-120b` → `openai/gpt-oss-20b`, both with low reasoning effort; each has its own limits, about 8K tokens a minute and 200K a day, and a lookup takes about 600 tokens) with a strict JSON schema, and takes the first answer that passes validation. A model that fails, times out (8 s) or answers off-schema is skipped. `qwen/qwen3.8-27b` was left out: in a comparison on Polish words it labelled most cases wrongly; medium reasoning on gpt-oss-120b cost 1.5× the tokens without being more accurate.
- Answers are cached in `lookups` by a hash of the request, shared by all users, so a word in a sentence is asked about once. Only cache misses count toward a limit of 300 model calls per user per day (`lookup_usage`).
- Only the sentence and the word are sent to Groq, never user data. Turn on Zero Data Retention in the Groq console (Data Controls).

Errors: `400 { error: "bad_request" }`, `401 { error: "unauthorized" }`, `404 { error: "not_found" }`, `413 { error: "too_large" }` (body > 2 MB), `429 { error: "rate_limited" }` (daily lookup limit), `500 { error: "internal" }`, `503 { error: "unavailable" }` (no model key or every model failed).

## Security

- No registration; the user is created from the console.
- Passwords use scrypt (N=2^17, r=8, p=1) with a salt and constant-time comparison.
- Every failed sign-in gets the same response; for an unknown user the password is checked against a random dummy hash, so an unknown and an existing user take the same time.
- There is one user, so the lockout is shared by every username, known or not: after 5 failures in a row sign-in is locked for 1 → 2 → 4 → 8 → 15 min; existing sessions are not affected.
- Each attempt is reserved with one atomic `update` before the password is hashed, so parallel requests can't get past the limit. A locked attempt is rejected without hashing, so a flood of sign-ins can't burn the CPU quota of the hosting.
- The session token is 32 random bytes; only its SHA-256 is stored. A session lives 90 days and is extended on use (at most once a day).
- CORS only for `FRONTEND_ORIGINS`; no cookies are used.
- `Cache-Control: no-store`, secure headers, 2 MB body limit, validation of every input, parameterized queries only, no error details in responses; the `Authorization` header is never logged.

## Checks

```bash
npm run check      # types (tsc) + Biome + tests
npm run format     # formatting
```

Tests never call a real model. `test/secrets.test.ts` fails if a tracked file contains something that looks like an API key or a Neon connection string, or if an `.env` file other than `.env.example` is tracked.

## Structure

```
migrations/             SQL migrations
scripts/
  migrate.ts            apply migrations
  user.ts               create a user / change the password
  lib/                  database connection for scripts, console input
src/
  index.ts              Vercel entry point
  dev.ts                local server
  create-app.ts         app assembly
  config.ts             environment variables
  types.ts              shared types
  http/                 middleware, errors, request body parsing
  auth/
    routes.ts           /api/auth/*
    login.ts            sign-in
    lockout.ts          lockout after failed attempts
    sessions.ts         sessions
    middleware.ts       token check
    password.ts         scrypt
    token.ts            tokens
  sync/
    routes.ts           POST /api/sync
    schema.ts           validation
    store.ts            sync SQL
  lookup/
    routes.ts           POST /api/lookup
    schema.ts           request and answer validation
    prompt.ts           prompts and JSON schemas for the models
    groq.ts             Groq chat request, model order
    ask.ts              first valid answer from the model chain
    store.ts            answer cache, daily limit
  db/                   Neon / PGlite, migrations
test/                   tests (in-memory PGlite, fake models, no secrets in tracked files)
```
