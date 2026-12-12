import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const gasDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = path.resolve(gasDir, '..');
const distDir = path.join(gasDir, 'dist');

fs.mkdirSync(distDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(gasDir, 'src/main.ts')],
  outfile: path.join(distDir, 'Code.js'),
  bundle: true,
  platform: 'neutral',
  target: 'es2020',
  format: 'iife',
  alias: {
    '@shared': path.join(rootDir, 'shared/src'),
  },
  footer: {
    js: [
      'function setupWorkbook() { return __gasEntry.setupWorkbook(); }',
      'function doPost(e) { return __gasEntry.doPost(e); }',
      'function doGet(e) { return __gasEntry.doGet(e); }',
    ].join('\n'),
  },
  globalName: '__gasEntry',
});

fs.copyFileSync(
  path.join(gasDir, 'appsscript.json'),
  path.join(distDir, 'appsscript.json'),
);
