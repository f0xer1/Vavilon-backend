import { runMigrations } from '../src/db/migrations.js';
import { openScriptDb } from './lib/script-db.js';

const db = await openScriptDb();
console.log(`База: ${db.label}`);
try {
  const applied = await runMigrations(db);
  console.log(applied.length > 0 ? `Застосовано: ${applied.join(', ')}` : 'Нових міграцій немає.');
} finally {
  await db.close();
}
