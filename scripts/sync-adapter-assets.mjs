// Copies the built bundle into the adapters that ship their own copy.
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const targets = [
  'adapters/python/kagger/static',
  'adapters/spring/src/main/resources/META-INF/resources/webjars/kagger',
  'adapters/laravel/resources/dist',
  'adapters/aspnet/Kagger.AspNetCore/assets',
  'adapters/ruby/lib/kagger/assets',
];

for (const target of targets) {
  mkdirSync(`${root}${target}`, { recursive: true });
  for (const file of ['kagger.js', 'kagger.css', 'kagger-khmer.css', 'kagger.svg']) {
    cpSync(`${root}dist/lib/${file}`, `${root}${target}/${file}`);
  }
  console.log(`copied bundle → ${target}`);
}
