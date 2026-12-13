import { cpSync } from 'node:fs';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/cli.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Bundle our own workspace code; keep real npm packages external.
  noExternal: ['@iqra/shared'],
  external: ['better-sqlite3'],
  // The bundle looks for migrations next to itself (MIGRATIONS_DIR in src/db/migrate.ts).
  onSuccess: async () => {
    cpSync('src/db/migrations', 'dist/migrations', { recursive: true });
  },
});
