// Runs every adapter's own test suite, so "do they all still agree?" is one command.
// Usage: npm run test:all-adapters            (after `npm run build`)
// Languages without a local toolchain run in a container when Docker is available; otherwise
// that adapter is reported as skipped rather than quietly passed.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const has = (command) => spawnSync(command, ['--version'], { stdio: 'ignore' }).status === 0;
const docker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
const inDocker = (image, dir, script) => ['docker', ['run', '--rm', '-v', `${root}${dir}:/src`, '-w', '/src', image, 'sh', '-c', script]];

const suites = [
  { name: 'Node (Express, Fastify, http)', run: () => ['node', ['scripts/test-node-adapters.mjs']] },
  {
    name: 'Python (FastAPI, Flask, Django)',
    run: () => (docker ? inDocker('python:3.11-slim', 'adapters/python', 'pip install -q --root-user-action=ignore ".[test]" >/dev/null 2>&1 && python -m pytest -q -p no:cacheprovider tests') : null),
  },
  { name: 'Go', run: () => (has('go') ? ['go', ['test', './...'], `${root}adapters/go`] : docker ? inDocker('golang:1.22', 'adapters/go', 'go test ./...') : null) },
  { name: 'Laravel (page and assets)', run: () => (has('php') ? ['php', ['tests/page_test.php'], `${root}adapters/laravel`] : docker ? inDocker('php:8.3-cli', 'adapters/laravel', 'php tests/page_test.php') : null) },
  { name: 'Ruby (Rack: Rails, Sinatra)', run: () => (has('ruby') ? ['ruby', ['test/kagger_test.rb'], `${root}adapters/ruby`] : docker ? inDocker('ruby:3.3-slim', 'adapters/ruby', 'ruby test/kagger_test.rb') : null) },
  { name: 'Spring Boot', run: () => (has('mvn') ? ['mvn', ['-q', 'test'], `${root}adapters/spring`] : docker ? ['docker', ['run', '--rm', '-v', `${root}adapters/spring:/src`, '-v', 'kagger-maven-cache:/root/.m2', '-w', '/src', 'maven:3.9-eclipse-temurin-17', 'mvn', '-q', 'test']] : null) },
  {
    name: 'ASP.NET Core',
    run: () => (has('dotnet') ? ['dotnet', ['test', '--nologo', '-v', 'q'], `${root}adapters/aspnet/Kagger.AspNetCore.Tests`] : docker ? inDocker('mcr.microsoft.com/dotnet/sdk:8.0', 'adapters/aspnet', 'cd Kagger.AspNetCore.Tests && dotnet test --nologo -v q') : null),
  },
];

/** The longest one suite may take, downloads included. */
const LIMIT = 8 * 60 * 1000;
const only = process.argv.slice(2).map((word) => word.toLowerCase());
let failed = 0;
const results = [];
for (const suite of suites) {
  if (only.length && !only.some((word) => suite.name.toLowerCase().includes(word))) continue;
  const command = suite.run();
  if (!command) {
    results.push(`SKIP  ${suite.name}  (no toolchain here, and no Docker)`);
    continue;
  }
  const [bin, args, cwd = root] = command;
  const started = Date.now();
  // A suite that downloads its dependencies in a container can stall on a bad connection: give up rather than hang.
  const done = spawnSync(bin, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: LIMIT, killSignal: 'SIGKILL' });
  const timedOut = done.error?.code === 'ETIMEDOUT' || done.signal === 'SIGKILL';
  const ok = !timedOut && done.status === 0 && !/^FAIL/m.test(done.stdout ?? '');
  if (!ok) {
    failed++;
    console.log(`${(done.stdout ?? '').split('\n').slice(-25).join('\n')}\n${(done.stderr ?? '').split('\n').slice(-15).join('\n')}`);
  }
  results.push(`${ok ? 'PASS' : timedOut ? 'TIMEOUT' : 'FAIL'}  ${suite.name}  (${((Date.now() - started) / 1000).toFixed(1)} s)`);
}
console.log(results.join('\n'));
process.exit(failed ? 1 : 0);
