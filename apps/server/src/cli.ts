import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { type Config, loadConfig } from './config';
import { type Db, openDatabase, type Sqlite } from './db/client';
import { runMigrations } from './db/migrate';
import {
  createOwner,
  formatUserTable,
  listAllUsers,
  resetPasswordByLoginId,
} from './modules/users/admin';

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

  let sqlite: Sqlite | undefined;
  try {
    const config = loadConfig();
    mkdirSync(dirname(config.DATABASE_PATH), { recursive: true });
    const opened = openDatabase(config.DATABASE_PATH);
    sqlite = opened.sqlite;
    runMigrations(opened.db, sqlite, {
      backupDir: config.BACKUP_DIR ?? join(dirname(config.DATABASE_PATH), 'backups'),
    });
    await COMMANDS[name]!.run(args, { db: opened.db, sqlite, config });
    return 0;
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  } finally {
    sqlite?.close();
  }
}

// Set exitCode instead of calling process.exit() so piped output is flushed first.
process.exitCode = await main(process.argv.slice(2));
