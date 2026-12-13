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
});
