import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import webpush from 'web-push';
import { type Config, loadConfig } from './config';
import { type Db, openDatabase, type Sqlite } from './db/client';
import { runMigrations } from './db/migrate';
import { backupDirFor } from './modules/system/backup-job';
import { manualBackup, restoreDatabase } from './modules/system/backup-tools';
import {
  createOwner,
  formatUserTable,
  listAllUsers,
  resetPasswordByLoginId,
} from './modules/users/admin';

/** `db` and `sqlite` open (and migrate) the database on first use; `config` never touches it. */
interface CliContext {
  db: Db;
  sqlite: Sqlite;
  config: Config;
}

interface Command {
  /** Shown in the usage text, e.g. "create-owner --name <name> --phone <phone>". */
  usage: string;
  summary: string;
  run(args: string[], ctx: CliContext): Promise<void>;
}

/** To add a command, add an entry here. Throw an Error to fail: main() prints it and exits 1. */
const COMMANDS: Record<string, Command> = {
  'create-owner': {
    usage: 'create-owner --name <name> --phone <phone>',
    summary: 'Create an owner login with a temporary password',
    async run(args, { db }) {
      const { values } = parseArgs({
        args,
        options: { name: { type: 'string' }, phone: { type: 'string' } },
      });
      if (!values.name || !values.phone) {
        throw new Error('Both --name and --phone are required.');
      }
      const { user, credentials } = await createOwner(db, {
        name: values.name,
        phone: values.phone,
      });
      console.log(`Owner created: ${user.name}`);
      console.log(`  Login ID:       ${credentials.loginId}`);
      console.log(`  Temp password:  ${credentials.tempPassword}`);
      console.log('Shown once. They must choose a new password at first sign-in.');
    },
  },
  'reset-password': {
    usage: 'reset-password <loginId>',
    summary: 'Issue a new temporary password and sign the user out everywhere',
    async run(args, { db }) {
      const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
      if (positionals.length !== 1) throw new Error('Give exactly one login ID.');
      const credentials = await resetPasswordByLoginId(db, positionals[0]!);
      console.log(`Password reset for ${credentials.loginId}`);
      console.log(`  Temp password:  ${credentials.tempPassword}`);
      console.log('Shown once. They must choose a new password at next sign-in.');
    },
  },
  'list-users': {
    usage: 'list-users',
    summary: 'List every login (owners, staff and family)',
    async run(_args, { db }) {
      const rows = listAllUsers(db);
      if (rows.length === 0) console.log('No users yet. Create the first owner with create-owner.');
      else for (const line of formatUserTable(rows)) console.log(line);
    },
  },
  vapid: {
    usage: 'vapid',
    summary: 'Print a new VAPID key pair for Web Push, as environment lines',
    async run() {
      const { publicKey, privateKey } = webpush.generateVAPIDKeys();
      console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
      console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
    },
  },
  backup: {
    usage: 'backup [--out <file>]',
    summary: 'Save a snapshot of the database (safe while the server runs)',
    async run(args, ctx) {
      const { values } = parseArgs({ args, options: { out: { type: 'string' } } });
      if (!existsSync(ctx.config.DATABASE_PATH)) {
        throw new Error(`No database at ${ctx.config.DATABASE_PATH}. Is DATABASE_PATH right?`);
      }
      const file = manualBackup(ctx.sqlite, ctx.config, values.out);
      console.log(`Backup written to ${file}`);
      console.log('It contains personal data: keep it somewhere private.');
    },
  },
  restore: {
    usage: 'restore <file>',
    summary: 'Replace the database with a backup (STOP THE SERVER FIRST)',
    async run(args, { config }) {
      const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
      if (positionals.length !== 1) throw new Error('Give exactly one backup file.');
      const backupFile = resolve(positionals[0]!);
      console.warn('!! STOP THE IQRA SERVER BEFORE RESTORING. !!');
      console.warn('   Restoring under a running server loses data and can leave it inconsistent.');
      const { preRestore } = restoreDatabase({
        backupFile,
        dbPath: config.DATABASE_PATH,
        backupDir: backupDirFor(config),
      });
      console.log(`Restored ${backupFile} as ${config.DATABASE_PATH}`);
      console.log(
        preRestore
          ? `The previous database was saved as ${preRestore}`
          : 'There was no previous database.',
      );
      console.log(
        'Start the server again. Migrations for a backup from an older version run at boot.',
      );
    },
  },
};

function usageText(): string {
  const width = Math.max(...Object.values(COMMANDS).map((c) => c.usage.length));
  return [
    'Usage: pnpm --filter @iqra/server cli <command>',
    '',
    ...Object.values(COMMANDS).map((c) => `  ${c.usage.padEnd(width)}  ${c.summary}`),
  ].join('\n');
}

async function main(argv: string[]): Promise<number> {
  const [name, ...args] = argv;
  if (!name || name === 'help' || name === '--help' || name === '-h') {
    console.log(usageText());
    return 0;
  }
  if (!Object.hasOwn(COMMANDS, name)) {
    console.error(`Unknown command: ${name}\n\n${usageText()}`);
    return 1;
  }

  let opened: { db: Db; sqlite: Sqlite } | undefined;
  try {
    const config = loadConfig();
    // Opened on first use, so `restore` can replace the file without holding it open, and works
    // even when the database it is about to replace is too damaged to open.
    const open = () => {
      if (!opened) {
        mkdirSync(dirname(config.DATABASE_PATH), { recursive: true });
        opened = openDatabase(config.DATABASE_PATH);
        runMigrations(opened.db, opened.sqlite, { backupDir: backupDirFor(config) });
      }
      return opened;
    };
    await COMMANDS[name]!.run(args, {
      config,
      get db() {
        return open().db;
      },
      get sqlite() {
        return open().sqlite;
      },
    });
    return 0;
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  } finally {
    opened?.sqlite.close();
  }
}

// Set exitCode instead of calling process.exit() so piped output is flushed first.
process.exitCode = await main(process.argv.slice(2));
