// Sets the version in every package file at once: `npm run version:set 0.2.0`.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version ?? '')) {
  console.error('Usage: npm run version:set <version>, e.g. 0.2.0');
  process.exit(2);
}
const root = fileURLToPath(new URL('..', import.meta.url));
const files = [
  ['package.json', /("version":\s*")[^"]+(")/],
  ['package-lock.json', /("name":\s*"api-kagger",\s*"version":\s*")[^"]+(")/g],
  ['adapters/python/pyproject.toml', /(\nversion = ")[^"]+(")/],
  ['adapters/python/kagger/__init__.py', /(__version__ = ")[^"]+(")/],
  ['adapters/spring/pom.xml', /(<artifactId>kagger-spring-boot-starter<\/artifactId>\s*<version>)[^<]+(<)/],
  ['adapters/spring/README.md', /(<version>)[^<]+(<\/version>)/],
  ['adapters/aspnet/Kagger.AspNetCore/Kagger.AspNetCore.csproj', /(<Version>)[^<]+(<)/],
  ['adapters/ruby/lib/kagger.rb', /(VERSION = ")[^"]+(")/],
  ['editors/vscode/package.json', /("version":\s*")[^"]+(")/],
  ['adapters/python/README.md', /(releases\/download\/v)\d+\.\d+\.\d+[\w.-]*?(\/api_kagger-)/],
  ['adapters/python/README.md', /(api_kagger-)\d+\.\d+\.\d+[\w.]*?(-py3-none-any\.whl)/],
  ['README.md', /(kagger-vscode-)\d+\.\d+\.\d+[\w.-]*?(\.vsix)/],
];
for (const [file, pattern] of files) {
  const before = readFileSync(root + file, 'utf8');
  const after = before.replace(pattern, `$1${version}$2`);
  if (after === before && !before.includes(version)) {
    console.error(`Could not find the version in ${file}`);
    process.exit(1);
  }
  writeFileSync(root + file, after);
  console.log(`${file} → ${version}`);
}
