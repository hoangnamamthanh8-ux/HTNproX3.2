#!/usr/bin/env node
/**
 * Cross-platform unit test runner (Windows / macOS / Linux).
 * Bundles src/utils/dspMath.test.ts with esbuild into os.tmpdir()
 * so tests do not depend on Unix /tmp/ or a global esbuild binary.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import { createRequire } from 'module';
import os from 'os';
import path from 'path';

const require = createRequire(import.meta.url);
const rootDir = process.cwd();
const outFile = path.join(os.tmpdir(), 'htnprox-dspMath.test.mjs');

const esbuild = require(
  require.resolve('esbuild', {
    paths: [rootDir, path.join(rootDir, 'node_modules', 'vite')],
  }),
);

await esbuild.build({
  entryPoints: [path.join(rootDir, 'src', 'utils', 'dspMath.test.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: outFile,
});

const result = spawnSync(process.execPath, ['--test', outFile], {
  stdio: 'inherit',
  cwd: rootDir,
});

try {
  fs.rmSync(outFile, { force: true });
} catch {
  // ignore temp cleanup errors
}

process.exit(result.status ?? 1);
