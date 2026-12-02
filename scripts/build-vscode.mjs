// Copies what the VS Code extension ships with into editors/vscode/media.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const media = `${root}editors/vscode/media`;
const files = [
  ['dist/lib/kagger.js', 'kagger.js'],
  ['dist/lib/kagger.css', 'kagger.css'],
  ['dist/lib/kagger-khmer.css', 'kagger-khmer.css'],
  ['dist/node/core.mjs', 'core.mjs'],
];

mkdirSync(media, { recursive: true });
for (const [from, to] of files) {
  if (!existsSync(`${root}${from}`)) {
    console.error(`${from} is missing. Run "npm run build" first.`);
    process.exit(1);
  }
  cpSync(`${root}${from}`, `${media}/${to}`);
}
cpSync(`${root}LICENSE`, `${root}editors/vscode/LICENSE`);
console.log('copied bundle → editors/vscode/media');
