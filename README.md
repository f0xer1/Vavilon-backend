# Vavilon — backend

API для Vavilon: вхід єдиного користувача і синхронізація даних між пристроями.
Уся логіка повторень живе на клієнті; сервер — просте сховище записів (`records`) з курсором синхронізації.

Стек: Hono на Vercel Functions, Neon Postgres (HTTP-драйвер), zod, TypeScript 7, Biome, Vitest + PGlite.

## Локальний запуск

Потрібен Node.js 22+. Без `DATABASE_URL` усе працює з локальним PGlite (Postgres у WASM) у `.data/pglite` — Docker і акаунти не потрібні.

```bash
npm install
npm run migrate        # створює локальну базу
npm run user:create    # логін і пароль вводяться в терміналі
npm run dev            # http://localhost:8787
```

PGlite відкривається лише одним процесом, тому `migrate` і `user:*` запускаються, коли dev-сервер зупинений.
Скинути локальну базу: зупинити сервер і видалити `.data/`.

## Змінні середовища

Локально їх можна покласти в `.env` (приклад — `.env.example`).

| Змінна | Опис |
|---|---|
| `DATABASE_URL` | Рядок підключення до Neon (Dashboard → Connect). Без нього — локальний PGlite. |
| `FRONTEND_ORIGINS` | Origin-и фронтенду через кому, напр. `https://<frontend>.vercel.app`. Лише їм дозволені запити (CORS). Локально за замовчуванням `http://localhost:5173`. |

## Міграції

SQL-файли в `migrations/` застосовуються за алфавітом, кожен в окремій транзакції; застосовані записуються в таблицю `_migrations`.

```bash
npm run migrate    # з DATABASE_URL — у Neon, без нього — у локальний PGlite
```

Для міграцій у Neon краще брати пряме (не `-pooler`) підключення.

## Користувач

Реєстрації немає. Користувач створюється тільки з консолі; пароль вводиться приховано, мінімум 12 символів.

```bash
npm run user:create            # або: npm run user:create -- <username>
npm run user:password          # новий пароль; знімає блокування і завершує всі сесії
```

Без терміналу (наприклад, у скрипті) логін і пароль читаються зі stdin по рядку: логін, пароль, повтор пароля.

## Деплой (Vercel + Neon)

1. **Neon**: створити проєкт, скопіювати рядок підключення.
2. Локально з `DATABASE_URL` у `.env`: `npm run migrate`, потім `npm run user:create`.
3. **Vercel**: імпортувати репозиторій. Hono визначається автоматично (точка входу — `src/index.ts`), `vercel.json` не потрібен.
4. Vercel → Settings → Environment Variables: `DATABASE_URL`, `FRONTEND_ORIGINS`.
5. Перевірити: `curl https://<backend>.vercel.app/api/health` → `{"ok":true}`.

### Окрема роль з мінімальними правами (необов'язково)

Щоб застосунок не мав прав на зміну схеми, створіть у Neon окрему роль (SQL Editor, від власника бази) і використовуйте її рядок підключення у Vercel. Міграції запускайте від власника.

```sql
create role vavilon_app with login password '<довгий випадковий пароль>';
grant usage on schema public to vavilon_app;
grant select, insert, update, delete on users, sessions, records to vavilon_app;
grant usage, select on sequence records_version_seq to vavilon_app;
```

Пароль можна згенерувати так: `openssl rand -base64 32`. Після міграцій з новими таблицями права треба видати й на них.

## API

Усе, крім `/api/health` і `/api/auth/login`, вимагає заголовок `Authorization: Bearer <token>`.

| Метод і шлях | Тіло | Відповідь |
|---|---|---|
| `GET /api/health` | — | `200 { ok: true }` |
| `POST /api/auth/login` | `{ username, password }` | `200 { token, username, expiresAt }` або `401 { error: "invalid_credentials" }` |
| `GET /api/auth/me` | — | `200 { username }` |
| `POST /api/auth/logout` | — | `204` |
| `POST /api/auth/logout-all` | — | `204` |
| `POST /api/sync` | `{ cursor: string \| null, changes: SyncRecord[] }` (≤ 500) | `200 { cursor, changes: SyncRecord[], hasMore }` (≤ 1000) |

`expiresAt` — мілісекунди від epoch.

```ts
type SyncRecord = {
  collection: 'courses' | 'blocks' | 'items' | 'events' | 'settings';
  id: string;
  updatedAt: number;
  deletedAt: number | null;
  data: Record<string, unknown>;
};
```

- `id` — 1..64 символи, `updatedAt` / `deletedAt` — цілі мілісекунди, `data` — до 100 КБ у JSON.
- Сервер в одній транзакції (з блокуванням на користувача) записує зміни: запис оновлюється, лише якщо вхідний `updatedAt` більший за збережений; з кількох версій одного запису в порції береться найновіша.
- Потім повертає всі записи, змінені після `cursor`, по зростанню. Якщо нового нічого немає — той самий `cursor`. `hasMore: true` — треба одразу запитати ще раз з новим `cursor`.
- Повторний запит безпечний.

Помилки: `400 { error: "bad_request" }`, `401 { error: "unauthorized" }`, `404 { error: "not_found" }`, `413 { error: "too_large" }` (тіло > 2 МБ), `500 { error: "internal" }`.

## Безпека

- Реєстрації немає; користувач створюється з консолі.
- Паролі — scrypt (N=2^17, r=8, p=1) із сіллю, порівняння за сталий час.
- Однакова відповідь на будь-яку невдалу спробу входу; для неіснуючого чи заблокованого користувача пароль перевіряється проти випадкового хешу-заглушки, щоб час відповіді був однаковий.
- Після 5 невдач поспіль вхід блокується на 1 → 2 → 4 → 8 → 15 хв; наявні сесії це не зачіпає.
- Токен сесії — 32 випадкові байти; у базі зберігається лише SHA-256. Сесія живе 90 днів і продовжується при використанні (не частіше разу на добу).
- CORS тільки для `FRONTEND_ORIGINS`; cookie не використовуються.
- `Cache-Control: no-store`, безпечні заголовки, ліміт тіла 2 МБ, валідація всіх входів, лише параметризовані запити, без деталей помилок у відповідях; заголовок `Authorization` не логується.

## Перевірки

```bash
npm run check      # типи (tsc) + Biome + тести
npm run format     # форматування
```

## Структура

```
migrations/             SQL-міграції
scripts/
  migrate.ts            застосувати міграції
  user.ts               створити користувача / змінити пароль
  lib/                  підключення до бази для скриптів, ввід з консолі
src/
  index.ts              точка входу для Vercel
  dev.ts                локальний сервер
  app.ts                збірка застосунку
  config.ts             змінні середовища
  types.ts              спільні типи
  http/                 middleware, помилки, розбір тіла запиту
  auth/
    routes.ts           /api/auth/*
    login.ts            вхід
    lockout.ts          блокування після невдалих спроб
    sessions.ts         сесії
    middleware.ts       перевірка токена
    password.ts         scrypt
    token.ts            токени
  sync/
    routes.ts           POST /api/sync
    schema.ts           валідація
    store.ts            SQL синхронізації
  db/                   Neon / PGlite, міграції
test/                   тести (PGlite у пам'яті)
```
