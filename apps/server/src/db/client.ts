import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';

export { schema };
export type Db = BetterSQLite3Database<typeof schema>;
/** The transaction handle passed to `db.transaction((tx) => ...)`. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Services accept either, so they work inside or outside a transaction. */
export type DbLike = Db | Tx;
export type Sqlite = Database.Database;

export function openDatabase(path: string): { sqlite: Sqlite; db: Db } {
  const sqlite = new Database(path);
  if (path !== ':memory:') sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');
  return { sqlite, db: drizzle(sqlite, { schema }) };
}
