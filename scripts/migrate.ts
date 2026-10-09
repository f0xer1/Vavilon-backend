import { runMigrations } from '../src/db/migrations.js';
import { openScriptDb } from './lib/script-db.js';

const db = await openScriptDb();
console.log(`Database: ${db.label}`);
try {
  const applied = await runMigrations(db);
  console.log(applied.length > 0 ? `Applied: ${applied.join(', ')}` : 'No new migrations.');
} finally {
  await db.close();
}
