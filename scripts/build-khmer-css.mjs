// Finishes dist/lib after Vite has built it:
//   kagger-khmer.css   the Khmer glyphs, inlined, fetched only by pages that show Khmer text
//   kagger.linked.css  the stylesheet with the typeface as files (fonts/*.woff2) instead of data: URLs,
//                      for pages whose Content-Security-Policy does not allow font-src data:
//   kagger.svg         the mark, used by the adapters as the page's icon
//   SHA256SUMS         checksums of everything, for people who copy the files
// and stamps the version at the top of the scripts and stylesheets.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const lib = `${root}dist/lib/`;
const { version } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
const banner = `/*! Kagger ${version} | MIT | https://github.com/kvsovanreach/api-kagger */\n`;
const minify = (css) => css.replace(/\/\*[^]*?\*\//g, '').replace(/\s*\n\s*/g, '').replace(/:\s+/g, ':').replace(/\s*\{\s*/g, '{');
const faces = (file) => readFileSync(`${root}src/${file}`, 'utf8').match(/@font-face\s*\{[^}]*\}/g).join('\n');
const inlined = (css) => css.replace(/url\('\.\/fonts\/([^']+)'\)/g, (_all, file) => `url(data:font/woff2;base64,${readFileSync(`${root}src/fonts/${file}`).toString('base64')})`);

mkdirSync(`${lib}fonts`, { recursive: true });
for (const file of readdirSync(`${root}src/fonts`).filter((name) => name.endsWith('.woff2'))) cpSync(`${root}src/fonts/${file}`, `${lib}fonts/${file}`);
cpSync(`${root}src/fonts/OFL.txt`, `${lib}fonts/OFL.txt`);
cpSync(`${root}assets/logo-mark.svg`, `${lib}kagger.svg`);

writeFileSync(`${lib}kagger-khmer.css`, `${banner}${minify(inlined(faces('khmer.css')))}\n`);

// The main stylesheet without its embedded faces, and both halves of the typeface as files.
// unicode-range lets the browser fetch the Khmer files only when Khmer text is on the page.
const built = readFileSync(`${lib}kagger.css`, 'utf8').replace(/^\/\*! Kagger[^\n]*\n/, '');
const withoutFaces = built.replace(/@font-face\s*\{[^}]*\}/g, '');
if (withoutFaces.includes('data:font/')) throw new Error('kagger.linked.css would still embed a font.');
const linkedFaces = minify(`${faces('styles.css')}\n${faces('khmer.css')}`).replace(/url\('\.\/fonts\//g, "url('./fonts/");
writeFileSync(`${lib}kagger.linked.css`, `${banner}:root{--kagger-fonts:linked}${linkedFaces}${withoutFaces}`);

for (const file of ['kagger.js', 'kagger.mjs', 'kagger.css']) {
  const text = readFileSync(`${lib}${file}`, 'utf8');
  if (!text.startsWith('/*! Kagger')) writeFileSync(`${lib}${file}`, banner + text);
}

const sums = [];
const walk = (dir, prefix = '') => {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) walk(`${dir}${entry.name}/`, `${prefix}${entry.name}/`);
    else if (entry.name !== 'SHA256SUMS') sums.push(`${createHash('sha256').update(readFileSync(`${dir}${entry.name}`)).digest('hex')}  ${prefix}${entry.name}`);
  }
};
walk(lib);
writeFileSync(`${lib}SHA256SUMS`, `${sums.join('\n')}\n`);
const size = (file) => `${(readFileSync(`${lib}${file}`).length / 1024).toFixed(1)} kB`;
console.log(`dist/lib/kagger-khmer.css ${size('kagger-khmer.css')}, kagger.linked.css ${size('kagger.linked.css')}, fonts/, kagger.svg, SHA256SUMS`);
