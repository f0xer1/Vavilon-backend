import { clearLockoutQuery } from '../src/auth/lockout.js';
import { hashPassword } from '../src/auth/password.js';
import { inTransaction } from '../src/db/db.js';
import { ask, askHidden, closeInput } from './lib/console-input.js';
import { openScriptDb, type ScriptDb } from './lib/script-db.js';

const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,64}$/;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 1024;
const USAGE = 'Usage: npm run user:create | npm run user:password [-- <username>]';

type Command = 'create' | 'password';

async function main(): Promise<void> {
  const command = parseCommand(process.argv[2]);
  const username = await askUsername(process.argv[3]);
  const db = await openScriptDb();
  console.log(`Database: ${db.label}`);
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
  const username = fromArgs ?? (await ask('Username: '));
  if (!USERNAME_PATTERN.test(username)) {
    throw new Error('Username: 3–64 characters, only Latin letters, digits, "_", ".", "-".');
  }
  return username;
}

async function askNewPassword(): Promise<string> {
  const password = await askHidden(`Password (at least ${MIN_PASSWORD_LENGTH} characters): `);
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(
      `Password must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters long.`,
    );
  }
  if ((await askHidden('Repeat password: ')) !== password) {
    throw new Error('Passwords do not match.');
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
    throw new Error(`User "${username}" already exists.`);
  }
  const passwordHash = await hashPassword(await askNewPassword());
  await db.query('insert into users (username, password_hash) values ($1, $2)', [
    username,
    passwordHash,
  ]);
  console.log(`User "${username}" created.`);
}

async function changePassword(db: ScriptDb, username: string): Promise<void> {
  const userId = await findUserId(db, username);
  if (!userId) {
    throw new Error(`User "${username}" not found.`);
  }
  const passwordHash = await hashPassword(await askNewPassword());
  await inTransaction(db, async () => {
    await db.query('update users set password_hash = $2 where id = $1', [userId, passwordHash]);
    await db.query(clearLockoutQuery().text);
    await db.query('delete from sessions where user_id = $1', [userId]);
  });
  console.log(`Password for "${username}" changed, lockout cleared, all sessions ended.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  closeInput();
  process.exit(1);
});
