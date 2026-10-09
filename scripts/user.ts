import { hashPassword } from '../src/auth/password.js';
import { inTransaction } from '../src/db/db.js';
import { ask, askHidden, closeInput } from './lib/console-input.js';
import { openScriptDb, type ScriptDb } from './lib/script-db.js';

const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,64}$/;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 1024;
const USAGE = 'Використання: npm run user:create | npm run user:password [-- <username>]';

type Command = 'create' | 'password';

async function main(): Promise<void> {
  const command = parseCommand(process.argv[2]);
  const username = await askUsername(process.argv[3]);
  const db = await openScriptDb();
  console.log(`База: ${db.label}`);
  try {
    if (command === 'create') await createUser(db, username);
    else await changePassword(db, username);
  } finally {
    await db.close();
    closeInput();
  }
}

function parseCommand(value: string | undefined): Command {
  if (value === 'create' || value === 'password') return value;
  throw new Error(USAGE);
}

async function askUsername(fromArgs: string | undefined): Promise<string> {
  const username = fromArgs ?? (await ask("Ім'я користувача: "));
  if (!USERNAME_PATTERN.test(username)) {
    throw new Error("Ім'я: 3–64 символи, лише латиниця, цифри, «_», «.», «-».");
  }
  return username;
}

async function askNewPassword(): Promise<string> {
  const password = await askHidden(`Пароль (мінімум ${MIN_PASSWORD_LENGTH} символів): `);
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(
      `Пароль має бути від ${MIN_PASSWORD_LENGTH} до ${MAX_PASSWORD_LENGTH} символів.`,
    );
  }
  if ((await askHidden('Повтори пароль: ')) !== password) {
    throw new Error('Паролі не збігаються.');
  }
  return password;
}

async function findUserId(db: ScriptDb, username: string): Promise<string | undefined> {
  const [user] = await db.query<{ id: string }>('select id from users where username = $1', [
    username,
  ]);
  return user?.id;
}

async function createUser(db: ScriptDb, username: string): Promise<void> {
  if (await findUserId(db, username)) {
    throw new Error(`Користувач «${username}» вже існує.`);
  }
  const passwordHash = await hashPassword(await askNewPassword());
  await db.query('insert into users (username, password_hash) values ($1, $2)', [
    username,
    passwordHash,
  ]);
  console.log(`Користувача «${username}» створено.`);
}

async function changePassword(db: ScriptDb, username: string): Promise<void> {
  const userId = await findUserId(db, username);
  if (!userId) {
    throw new Error(`Користувача «${username}» не знайдено.`);
  }
  const passwordHash = await hashPassword(await askNewPassword());
  await inTransaction(db, async () => {
    await db.query(
      'update users set password_hash = $2, failed_logins = 0, locked_until = null where id = $1',
      [userId, passwordHash],
    );
    await db.query('delete from sessions where user_id = $1', [userId]);
  });
  console.log(`Пароль для «${username}» змінено, блокування знято, усі сесії завершено.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  closeInput();
  process.exit(1);
});
