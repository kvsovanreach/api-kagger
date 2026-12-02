// Writes dist/lib/kagger-khmer.css: src/khmer.css with its font files inlined, so it is one file to serve.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = readFileSync(`${root}src/khmer.css`, 'utf8');
const css = source
  .replace(/\/\*[^]*?\*\//g, '')
  .replace(/url\('\.\/fonts\/([^']+)'\)/g, (_all, file) => `url(data:font/woff2;base64,${readFileSync(`${root}src/fonts/${file}`).toString('base64')})`)
  .replace(/\s*\n\s*/g, '')
  .replace(/:\s+/g, ':')
  .replace(/\s*\{\s*/g, '{');
mkdirSync(`${root}dist/lib`, { recursive: true });
writeFileSync(`${root}dist/lib/kagger-khmer.css`, `/* Khmer Digital (Khmer glyphs). SIL Open Font License 1.1. */${css}\n`);
console.log(`dist/lib/kagger-khmer.css  ${(css.length / 1024).toFixed(1)} kB`);
