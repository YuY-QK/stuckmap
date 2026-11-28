import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/cli.ts'],
    format: ['esm'],
    target: 'node20',
    platform: 'node',
    clean: true,
    sourcemap: true,
    banner: { js: '#!/usr/bin/env node' },
    // esbuild is only used to bundle the report app when running from source.
    external: ['esbuild'],
  },
  {
    // Browser app inlined into every HTML report; loaded next to dist/cli.js.
    entry: { 'report-app': 'src/report/app.ts' },
    format: ['iife'],
    platform: 'browser',
    target: 'es2020',
    minify: true,
    sourcemap: false,
    outExtension: () => ({ js: '.js' }),
  },
]);
