// The files a page loads, and how to hand them to an application that serves them itself.
// Used by `kagger copy-assets` and by the Vite plugin (api-kagger/vite).
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
/** Where the built files are in the package. */
export const libDir = join(root, 'dist', 'lib');

export const CONTENT_TYPES = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  txt: 'text/plain; charset=utf-8',
};

/**
 * The files for one way of loading the typeface, as paths under dist/lib. By default the
 * stylesheets carry the fonts (kagger.css, and kagger-khmer.css for pages with Khmer text);
 * `linked` gives kagger.linked.css with the fonts as files, for a policy without font-src data:.
 */
export function assetFiles({ linked = false } = {}) {
  if (!linked) return ['kagger.js', 'kagger.css', 'kagger-khmer.css', 'kagger.svg'];
  const fonts = existsSync(join(libDir, 'fonts')) ? readdirSync(join(libDir, 'fonts')).sort().map((name) => `fonts/${name}`) : [];
  return ['kagger.js', 'kagger.linked.css', 'kagger.svg', ...fonts];
}

/** The checksums the package was built with: file → sha256, from dist/lib/SHA256SUMS. */
function checksums() {
  const file = join(libDir, 'SHA256SUMS');
  if (!existsSync(file)) throw new Error('api-kagger has no dist/lib/SHA256SUMS: the package is incomplete (from a checkout, run "npm run build:lib").');
  return new Map(readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => [line.slice(66), line.slice(0, 64)]));
}

/**
 * Reads the files and checks each against SHA256SUMS. Throws, before anything is written
 * anywhere, when a file is missing or is not the one the package was built with.
 */
export function readAssets(options = {}) {
  const sums = checksums();
  const files = assetFiles(options);
  if (options.linked && !files.some((name) => name.startsWith('fonts/'))) throw new Error('api-kagger has no dist/lib/fonts: the package is incomplete.');
  return files.map((name) => {
    const path = join(libDir, name);
    if (!existsSync(path)) throw new Error(`api-kagger has no dist/lib/${name}: the package is incomplete.`);
    const bytes = readFileSync(path);
    const expected = sums.get(name);
    if (!expected) throw new Error(`dist/lib/SHA256SUMS does not list ${name}.`);
    if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error(`dist/lib/${name} does not match its checksum in SHA256SUMS: it was changed after the package was built.`);
    return { name, path, bytes };
  });
}

/**
 * Copies the files, with the licence, into `dir` and returns their names. Nothing is written
 * unless every file is present and matches its checksum.
 */
export function copyAssets(dir, options = {}) {
  const assets = readAssets(options);
  const licence = join(root, 'LICENSE');
  if (!existsSync(licence)) throw new Error('api-kagger has no LICENSE file: the package is incomplete.');
  for (const { name, path } of assets) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    copyFileSync(path, join(dir, name));
  }
  copyFileSync(licence, join(dir, 'LICENSE'));
  return [...assets.map((a) => a.name), 'LICENSE'];
}

/** The package version these files are. */
export const assetsVersion = () => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
