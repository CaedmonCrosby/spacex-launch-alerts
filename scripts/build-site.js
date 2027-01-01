/**
 * Builds the static site assets into public/assets (or --outdir <dir>):
 * site.css from site/styles.css and design/tokens.json, the page scripts,
 * and the self-hosted Geist fonts with their licence.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { themeCss } from './theme.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

const { values } = parseArgs({ options: { outdir: { type: 'string' } } });
const outdir = resolve(root, values.outdir ?? 'public/assets');

const tokens = JSON.parse(readFileSync(join(root, 'design/tokens.json'), 'utf8'));
writeFileSync(join(root, 'site/theme.css'), themeCss(tokens));

mkdirSync(join(outdir, 'fonts'), { recursive: true });

const tailwindCli = join(dirname(require.resolve('@tailwindcss/cli/package.json')), 'dist/index.mjs');
execFileSync(
  process.execPath,
  [tailwindCli, '--input', join(root, 'site/styles.css'), '--output', join(outdir, 'site.css'), '--minify'],
  { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] },
);

await build({
  entryPoints: [join(root, 'site/index.ts'), join(root, 'site/launches.ts')],
  outdir,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
});

// geist only exports its font loaders, so locate the package through one of them.
const geistDist = dirname(require.resolve('geist/font/sans'));
copyFileSync(join(geistDist, 'fonts/geist-sans/Geist-Variable.woff2'), join(outdir, 'fonts/Geist-Variable.woff2'));
copyFileSync(join(geistDist, 'fonts/geist-mono/GeistMono-Variable.woff2'), join(outdir, 'fonts/GeistMono-Variable.woff2'));
copyFileSync(join(geistDist, '../LICENSE.txt'), join(outdir, 'fonts/OFL.txt'));

console.info(`Built site assets in ${outdir}`);
