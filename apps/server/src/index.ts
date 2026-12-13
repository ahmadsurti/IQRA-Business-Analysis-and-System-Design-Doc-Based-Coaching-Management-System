import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { serve } from '@hono/node-server';
import { todayIST } from '@iqra/shared';
import { createApp } from './app';
import { loadConfig } from './config';
import { openDatabase } from './db/client';
import { runMigrations } from './db/migrate';
import { ensureCurrentAcademicYear } from './modules/academics/current-year';
import { createNotifier } from './modules/push/notifier';
import { startBackupJob } from './modules/system/backup-job';
import { bootstrapInitialOwner } from './modules/users/bootstrap';

const config = loadConfig();
mkdirSync(dirname(config.DATABASE_PATH), { recursive: true });
const { db, sqlite } = openDatabase(config.DATABASE_PATH);

const backupDir = config.BACKUP_DIR ?? join(dirname(config.DATABASE_PATH), 'backups');
const applied = runMigrations(db, sqlite, { backupDir });
ensureCurrentAcademicYear(db, todayIST());
await bootstrapInitialOwner(db, config);
const stopBackups = startBackupJob(sqlite, config);

const app = createApp({ db, sqlite, config, notifier: createNotifier(db, config) });
const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  console.log(
    JSON.stringify({
      level: 'info',
      msg: 'IQRA listening',
      port: info.port,
      migrationsApplied: applied,
    }),
  );
});

function shutdown(signal: string) {
  console.log(JSON.stringify({ level: 'info', msg: `received ${signal}, shutting down` }));
  stopBackups();
  server.close(() => {
    sqlite.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
