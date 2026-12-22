// Tests the `kagger` command line. Usage: `npm run build:lib && npm run test:cli` (needs Chrome).
import { execFile, spawn } from 'node:child_process';
import { generateKeyPairSync, verify as cryptoVerify } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { engine, isChrome, launch } from './browser.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'bin/kagger.mjs');
const sample = join(root, 'public/sample.yaml');
const previous = join(root, 'tests/fixtures/sample-previous.yaml');
const tmp = mkdtempSync(join(tmpdir(), 'kagger-cli-'));
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const run = (...args) =>
  new Promise((resolve) =>
    execFile(process.execPath, [cli, ...args], { cwd: tmp }, (err, stdout, stderr) =>
      resolve({ code: err?.code ?? 0, stdout, stderr }),
    ),
  );

const browser = await launch();
const renders = async (url) => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('.intro h1', { timeout: 10000 });
  const out = { title: await page.textContent('.intro h1'), brand: await page.textContent('.brand'), ops: await page.locator('.op').count(), tryIt: await page.locator('.console').count(), errors };
  await page.close();
  return out;
};

// build → a folder that works straight from disk
let res = await run('build', sample, '-o', 'site', '--title', 'Trailhead', '--no-try-it');
check('build exits cleanly', res.code === 0, res.stderr);
check('build writes index.html, kagger.js and kagger.css', ['index.html', 'kagger.js', 'kagger.css'].every((f) => existsSync(join(tmp, 'site', f))));
let page = await renders(pathToFileURL(join(tmp, 'site/index.html')).href);
check('built site renders from file://', page.title === 'Trailhead API' && page.ops === 12 && page.errors.length === 0, JSON.stringify(page));
check('build applies --title and --no-try-it', page.brand === 'Trailhead' && page.tryIt === 0);
check('page title defaults to the API title', readFileSync(join(tmp, 'site/index.html'), 'utf8').includes('<title>Trailhead API reference</title>'));

// build --single-file
res = await run('build', sample, '--out', 'one', '--single-file');
check('single-file build writes only index.html', res.code === 0 && existsSync(join(tmp, 'one/index.html')) && !existsSync(join(tmp, 'one/kagger.js')));
page = await renders(pathToFileURL(join(tmp, 'one/index.html')).href);
check('single-file build renders from file://', page.title === 'Trailhead API' && page.errors.length === 0, JSON.stringify(page.errors));

// JSON input
writeFileSync(join(tmp, 'api.json'), JSON.stringify({ openapi: '3.0.3', info: { title: 'JSON </script> API', version: '1' }, paths: {} }));
res = await run('build', 'api.json', '-o', 'json-site');
page = await renders(pathToFileURL(join(tmp, 'json-site/index.html')).href);
check('JSON specs build and titles cannot break the page', res.code === 0 && page.title === 'JSON </script> API');

// a spec split across files is bundled into the page
res = await run('build', join(root, 'tests/fixtures/multi/openapi.yaml'), '-o', 'multi');
check('build bundles referenced files and warns about missing ones', res.code === 0 && res.stdout.includes('bundled 4 referenced files') && res.stderr.includes('missing.yaml'));
page = await renders(pathToFileURL(join(tmp, 'multi/index.html')).href);
check('multi-file spec renders from file://', page.title === 'Multi-file API' && page.ops === 2 && page.errors.length === 0, JSON.stringify(page));

// a spec fetched from the network must not be able to read local files
{
  writeFileSync(join(tmp, 'secret.yaml'), 'Secret:\n  type: string\n  description: TOP-SECRET-VALUE\n');
  const remote = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/yaml' });
    response.end(`openapi: 3.0.3\ninfo: { title: Remote, version: '1' }\npaths: {}\ncomponents:\n  schemas:\n    Stolen:\n      $ref: '${pathToFileURL(join(tmp, 'secret.yaml')).href}#/Secret'\n`);
  });
  await new Promise((done) => remote.listen(0, '127.0.0.1', done));
  res = await run('build', `http://127.0.0.1:${remote.address().port}/openapi.yaml`, '-o', 'remote');
  const built = existsSync(join(tmp, 'remote/index.html')) ? readFileSync(join(tmp, 'remote/index.html'), 'utf8') : '';
  check('a remote spec cannot pull local files into the build', res.code === 0 && res.stderr.includes('may not reference local files') && built.includes('Remote') && !built.includes('TOP-SECRET-VALUE'), res.stderr);
  remote.close();
}

// filter: the spec without what an audience may not see
{
  writeFileSync(join(tmp, 'guarded.yaml'), `openapi: 3.0.3
info: { title: Guarded, version: '1' }
paths:
  /open:
    get: { operationId: open, responses: { '200': { description: ok } } }
  /refunds:
    post:
      operationId: refund
      x-kagger-roles: [support]
      responses: { '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Refund' } } } } }
  /debug:
    get: { operationId: debug, x-internal: true, responses: { '200': { description: ok } } }
components:
  schemas:
    Refund: { type: object }
`);
  res = await run('filter', 'guarded.yaml');
  check('filter prints the spec for a visitor without roles', res.code === 0 && Object.keys(JSON.parse(res.stdout).paths).join() === '/open' && !res.stdout.includes('Refund'), res.stdout.slice(0, 200));
  res = await run('filter', 'guarded.yaml', '--roles', 'support,billing', '--show-internal', '--format', 'yaml');
  check('filter --roles and --show-internal keep what they allow, as YAML', res.code === 0 && res.stdout.includes('/refunds:') && res.stdout.includes('/debug:') && res.stdout.startsWith('openapi: 3.0.3') && !res.stdout.includes('x-kagger-roles'), res.stdout.slice(0, 200));
  res = await run('build', 'guarded.yaml', '-o', 'guarded-site', '--roles', 'nobody');
  const site = readFileSync(join(tmp, 'guarded-site/index.html'), 'utf8');
  check('build --roles leaves hidden endpoints out of the page', res.code === 0 && site.includes('/open') && !site.includes('/refunds') && !site.includes('/debug'));
  res = await run('build', 'guarded.yaml', '-o', 'unfiltered-site');
  check('build without audience options leaves the spec as it is', readFileSync(join(tmp, 'unfiltered-site/index.html'), 'utf8').includes('/refunds'));
}

// several specs in one site, with guide pages and a comparison
writeFileSync(join(tmp, 'guide.md'), '# Authentication\n\nSend a **bearer** token.\n');
res = await run('build', previous, sample, '-o', 'multi-site', '--page', 'guide.md', '--previous', previous, '--previous', previous);
check('build accepts several specs and --page', res.code === 0 && res.stdout.includes('Built docs for 2 APIs'), res.stdout + res.stderr);
{
  const p = await browser.newPage();
  await p.goto(pathToFileURL(join(tmp, 'multi-site/index.html')).href);
  await p.waitForSelector('.intro h1');
  const first = await p.textContent('[data-testid="api-switch"]');
  await p.click('[data-testid="api-switch"]');
  const options = await p.locator('.select-menu [role="option"]').allTextContents();
  await p.keyboard.press('Escape');
  check('the built site has a switcher, a guide page and a comparison', first.trim() === 'Trailhead API 1.3.0' && options.join('|') === 'Trailhead API 1.3.0|Trailhead API 1.4.0' && (await p.textContent('#page-authentication')).includes('Send a bearer token.') && (await p.locator('[data-testid="changes"]').count()) === 1 && (await p.locator('[data-testid="changes-1"]').count()) === 1, `${first} / ${options}`);
  await p.close();
}

// lint
res = await run('lint', sample);
check('lint passes the sample and lists suggestions', res.code === 0 && res.stdout.includes('sample.yaml: 6 suggestions') && res.stdout.includes('[error-response]'), res.stdout.slice(-200));
res = await run('lint', sample, '--fail-on', 'info');
check('lint --fail-on info exits 1 on suggestions', res.code === 1);
writeFileSync(join(tmp, 'thin.json'), JSON.stringify({ swagger: '2.0', info: { title: 'Thin', version: '1' }, paths: { '/a/{id}': { get: { responses: {} } } } }));
res = await run('lint', 'thin.json', '--format', 'json');
const lintReport = JSON.parse(res.stdout);
check('lint exits 1 on errors and can print JSON, also for Swagger 2.0', res.code === 1 && lintReport.counts.error >= 2 && lintReport.issues.some((i) => i.rule === 'path-params'));
writeFileSync(join(tmp, 'rules.yaml'), `extends: strict
rules:
  error-response: off
  operation-id-case: error
custom:
  - id: operation-id-case
    target: operation
    field: operationId
    casing: snake
  - id: owner
    target: operation
    field: x-owner
    severity: info
    message: "No team owns this endpoint."
    when: { method: delete }
`);
res = await run('lint', sample, '--config', 'rules.yaml', '--format', 'json');
const custom = JSON.parse(res.stdout);
check('lint --config applies a preset, overrides and custom rules', res.code === 1 && !custom.issues.some((i) => i.rule === 'error-response') && custom.counts.info === 1 && custom.issues.some((i) => i.rule === 'operation-id-case' && i.severity === 'error') && custom.issues.find((i) => i.rule === 'owner')?.message === 'No team owns this endpoint.', JSON.stringify(custom.counts));
res = await run('lint', sample, '--preset', 'minimal');
check('lint --preset minimal reports errors only', res.code === 0 && res.stdout.includes('no problems found'), res.stdout.slice(-120));
writeFileSync(join(tmp, 'bad-rules.json'), JSON.stringify({ rules: { nope: 'loud' }, custom: [{ id: 'x', target: 'field' }] }));
res = await run('lint', sample, '--config', 'bad-rules.json');
check('lint explains a bad config', res.code === 2 && res.stderr.includes('"nope", which is not a rule') && res.stderr.includes('"target" must be one of'), res.stderr);
writeFileSync(join(tmp, '.kagger-lint.json'), JSON.stringify({ rules: { 'error-response': 'off' } }));
res = await run('lint', sample);
check('lint picks up .kagger-lint.json from the working directory', res.code === 0 && !res.stdout.includes('[error-response]'));
rmSync(join(tmp, '.kagger-lint.json'));
res = await run('lint', 'thin.json', '--format', 'github');
check('lint --format github prints annotations with the file and line', res.code === 1 && /^::error file=thin\.json,line=\d+,title=path-params%3A GET \/a\/\{id\}::The path has \{id\}/m.test(res.stdout) && res.stdout.includes('::warning file=thin.json'), res.stdout.slice(0, 300));
res = await run('lint', sample, '--fail-on', 'sometimes');
check('lint rejects a bad --fail-on', res.code === 2);

// diff
res = await run('diff', previous, sample);
check('diff lists breaking changes first and summarizes', res.code === 0 && res.stdout.indexOf('BREAKING') < res.stdout.indexOf('added') && res.stdout.includes('Endpoint removed (Sign out everywhere)') && /1\.3\.0 → 1\.4\.0: \d+ breaking, 1 deprecated/.test(res.stdout), res.stdout.slice(-160));
res = await run('diff', previous, sample, '--fail-on-breaking', '--format', 'markdown');
check('diff --fail-on-breaking exits 1, and prints a Markdown changelog', res.code === 1 && res.stdout.startsWith('## 1.4.0 (since 1.3.0)') && res.stdout.includes('### Breaking changes'));
res = await run('diff', sample, sample, '--fail-on-breaking');
check('diff of a spec with itself finds nothing', res.code === 0 && res.stdout.includes('no changes'));
res = await run('diff', sample);
check('diff needs two specs', res.code === 2);

// errors
res = await run('build', 'missing.yaml');
check('a missing file is a usage error', res.code === 2 && res.stderr.includes('Could not read'));
writeFileSync(join(tmp, 'notes.txt'), 'hello: world\n');
res = await run('build', 'notes.txt');
check('a non-OpenAPI file is rejected', res.code === 2 && res.stderr.includes('does not look like'));
res = await run('build');
check('a missing spec argument is explained', res.code === 2 && res.stderr.includes('kagger build openapi.yaml'));
res = await run('frobnicate', sample);
check('unknown commands are rejected', res.code === 2);
res = await run('build', sample, '--theme', 'neon');
check('bad --theme is rejected', res.code === 2);
res = await run('--help');
check('--help prints usage', res.code === 0 && res.stdout.includes('kagger build <spec>'));
res = await run('--version');
check('--version prints the version', /^\d+\.\d+\.\d+/.test(res.stdout));

// copy-assets → the files a page loads, in a folder of your own
res = await run('copy-assets', 'public/kagger');
check('copy-assets copies the files a page needs with the licence, and says which version', res.code === 0 && ['kagger.js', 'kagger.css', 'kagger-khmer.css', 'kagger.svg', 'LICENSE'].every((f) => existsSync(join(tmp, 'public/kagger', f))) && !existsSync(join(tmp, 'public/kagger/fonts')) && /Copied Kagger \d+\.\d+\.\d+/.test(res.stdout), res.stdout + res.stderr);
check('the copied script is the built one', readFileSync(join(tmp, 'public/kagger/kagger.js'), 'utf8') === readFileSync(join(root, 'dist/lib/kagger.js'), 'utf8'));
res = await run('assets', '--linked');
check('--linked copies the stylesheet with fonts as files, into ./kagger by default ("assets" is the same command)', res.code === 0 && existsSync(join(tmp, 'kagger/kagger.linked.css')) && existsSync(join(tmp, 'kagger/fonts/KhmerDigital-Regular.latin.woff2')) && existsSync(join(tmp, 'kagger/LICENSE')) && !existsSync(join(tmp, 'kagger/kagger.css')), res.stdout + res.stderr);
{
  // A package whose files are missing or altered must copy nothing. Tried on a copy of the package's own layout.
  const fake = join(tmp, 'pkg');
  for (const dir of ['bin', 'shared', 'adapters/node', 'dist/lib', 'dist/node']) cpSync(join(root, dir), join(fake, dir), { recursive: true });
  for (const file of ['package.json', 'LICENSE']) cpSync(join(root, file), join(fake, file));
  symlinkSync(join(root, 'node_modules'), join(fake, 'node_modules'));
  const runFake = (...args) => new Promise((done) => execFile(process.execPath, [join(fake, 'bin/kagger.mjs'), ...args], { cwd: tmp }, (err, stdout, stderr) => done({ code: err?.code ?? 0, stdout, stderr })));
  writeFileSync(join(fake, 'dist/lib/kagger.css'), `${readFileSync(join(fake, 'dist/lib/kagger.css'), 'utf8')}\n.kagger{}`);
  res = await runFake('copy-assets', 'altered');
  check('copy-assets refuses a file that does not match SHA256SUMS, and writes nothing', res.code === 1 && res.stderr.includes('kagger.css does not match its checksum') && !existsSync(join(tmp, 'altered')), res.stdout + res.stderr);
  rmSync(join(fake, 'dist/lib/kagger-khmer.css'));
  cpSync(join(root, 'dist/lib/kagger.css'), join(fake, 'dist/lib/kagger.css'));
  res = await runFake('copy-assets', 'missing');
  check('copy-assets refuses when a file is missing, and writes nothing', res.code === 1 && res.stderr.includes('no dist/lib/kagger-khmer.css') && !existsSync(join(tmp, 'missing')), res.stdout + res.stderr);
}
{
  // What the package promises to resolve: the browser files by name, for bundlers and copy scripts.
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const named = ['./kagger.js', './kagger.css', './kagger-khmer.css', './kagger.linked.css', './kagger.svg', './SHA256SUMS'];
  check('the package exports the browser files by name', named.every((name) => typeof pkg.exports[name] === 'string' && existsSync(join(root, pkg.exports[name]))) && pkg.exports['./fonts/*'] === './dist/lib/fonts/*' && pkg.exports['./dist/lib/*'] === './dist/lib/*');
}

const startServer = (args) =>
  new Promise((resolve) => {
    const proc = spawn(process.execPath, [cli, ...args], { cwd: tmp });
    let out = '';
    const done = (value) => resolve({ proc, url: value, log: () => out });
    proc.stdout.on('data', (d) => {
      out += d;
      const m = /http:\/\/localhost:\d+\//.exec(out);
      if (m) done(m[0]);
    });
    proc.on('exit', () => done(null));
    setTimeout(() => done(null), 8000);
  });
// run: a collection against a live server (the mock), with chained variables and checks
{
  const { proc, url, log } = await startServer(['mock', sample, '--port', '0']);
  if (!url) check('mock starts for run', false, log());
  else {
    const collection = { kagger: 1, api: 'Trailhead API', requests: [
      { name: 'Book', method: 'post', path: '/reservations', values: { params: {}, body: '{"campsite_id":"cs_1","check_in":"2026-07-03","check_out":"2026-07-06","guests":2}', contentType: 'application/json', form: {} }, checks: [{ type: 'status', equals: 201 }, { type: 'spec' }], captures: [{ path: 'id', name: 'rid' }] },
      { name: 'Read it back', method: 'get', path: '/reservations/{reservationId}', values: { params: { 'path:reservationId': '{{rid}}' }, body: '', contentType: null, form: {} } },
      { name: 'Expect the impossible', method: 'get', path: '/campsites', values: { params: {}, body: '', contentType: null, form: {} }, checks: [{ type: 'status', equals: 418 }] },
    ] };
    writeFileSync(join(tmp, 'requests.json'), JSON.stringify(collection));
    res = await run('run', sample, 'requests.json', '--server', url, '--auth', 'bearerAuth=demo');
    check('run sends the requests in order, chaining a captured value', res.stdout.includes('ok    Book') && res.stdout.includes('/reservations/rs_1001') && res.stdout.includes('ok    Read it back'), res.stdout);
    check('run reports a failed check and exits 1', res.code === 1 && res.stdout.includes('FAIL  Expect the impossible') && res.stdout.includes('status is 418: got 200') && res.stdout.includes('2 passed, 1 failed'));
    res = await run('run', sample, 'requests.json', '--server', url);
    check('run without credentials fails the protected requests', res.code === 1 && res.stdout.includes('FAIL  Book'));
    res = await run('run', sample, 'requests.json', '--server', url, '--auth', 'bearerAuth=demo', '--format', 'json');
    check('run can print JSON', JSON.parse(res.stdout).passed === 2);
    res = await run('run', sample, 'requests.json', '--server', 'nope');
    check('run rejects a server that is not a URL', res.code === 2);
  }
  proc.kill();
}

// verify: the mock agrees with its own spec; a server that drifted does not
{
  const { proc, url, log } = await startServer(['mock', sample, '--port', '0']);
  if (!url) check('mock starts for verify', false, log());
  else {
    res = await run('verify', sample, '--server', url, '--auth', 'bearerAuth=demo');
    check('verify calls the read endpoints and skips the ones that change data', res.code === 0 && res.stdout.includes('ok       GET /campsites/{campsiteId}  → 200') && res.stdout.includes('skipped  POST /reservations') && res.stdout.includes('7 match the spec, 0 drifted, 0 could not be reached, 5 skipped'), res.stdout.slice(-300));
    res = await run('verify', sample, '--server', url, '--auth', 'bearerAuth=demo', '--unsafe', '--format', 'json');
    const all = JSON.parse(res.stdout);
    check('verify --unsafe also calls the writes, and explains what it cannot send', all.counts.ok === 11 && all.counts.skipped === 1 && all.results.find((r) => r.outcome === 'skipped').detail.includes('file uploads are not sent'), JSON.stringify(all.counts));
    res = await run('verify', sample, '--server', url, '--operation', 'getCurrentGuest', '--operation', 'GET /campsites', '--strict');
    check('verify --operation narrows the run, and --strict rejects a documented error', res.code === 1 && res.stdout.includes('ok       GET /campsites ') && res.stdout.includes('DRIFT    GET /guests/me  → 401') && res.stdout.includes('1 match the spec, 1 drifted'), res.stdout);
    res = await run('verify', sample, '--server', url, '--operation', 'nope');
    check('verify rejects an --operation that matches nothing', res.code === 2);
  }
  proc?.kill();
  const drifted = createServer((request, response) => {
    if (request.url.startsWith('/campsites?') || request.url === '/campsites') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ data: [{ id: 7, name: 'Pine Flat' }], next_cursor: null }));
    } else if (request.url === '/guests/me') {
      response.writeHead(503, { 'content-type': 'application/json' });
      response.end('{"error":"down"}');
    } else {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<p>hello</p>');
    }
  });
  await new Promise((done) => drifted.listen(0, done));
  const driftUrl = `http://localhost:${drifted.address().port}`;
  res = await run('verify', sample, '--server', driftUrl, '--auth', 'bearerAuth=demo');
  check('verify reports a wrong field type, an undocumented status and a wrong content type', res.code === 1 && /DRIFT    GET \/campsites  → 200[^]*data\[0\]\.id/.test(res.stdout) && res.stdout.includes('Status 503 is not documented') && res.stdout.includes('Content type text/html is not listed'), res.stdout.slice(0, 900));
  res = await run('verify', sample, '--server', driftUrl, '--bail');
  check('verify --bail stops at the first problem', res.code === 1 && res.stdout.includes('1 drifted') && !res.stdout.includes('/guests/me'));
  drifted.close();
  res = await run('verify', sample, '--server', driftUrl, '--operation', 'GET /campsites');
  check('verify reports a server that cannot be reached', res.code === 1 && res.stdout.includes('ERROR    GET /campsites') && res.stdout.includes('1 could not be reached'), res.stdout);
}

// verify --oauth: sign in as the client, or with a device code, before calling the API
{
  let polls = 0;
  const idp = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const form = new URLSearchParams(body);
      const json = (status, value) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
      if (request.url === '/token' && form.get('grant_type') === 'client_credentials') {
        const basic = Buffer.from((request.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString();
        return basic === 'robot:s3cret' && form.get('scope') === 'read' ? json(200, { access_token: 'machine-token', token_type: 'Bearer' }) : json(401, { error: 'invalid_client' });
      }
      if (request.url === '/device') return json(200, { device_code: 'dev-1', user_code: 'WDJB-MJHT', verification_uri: `http://127.0.0.1:${idp.address().port}/activate`, interval: 1, expires_in: 60 });
      if (request.url === '/token' && form.get('device_code') === 'dev-1') return ++polls < 2 ? json(400, { error: 'authorization_pending' }) : json(200, { access_token: 'device-token' });
      if (request.url === '/things') return ['Bearer machine-token', 'Bearer device-token'].includes(request.headers.authorization) ? json(200, { ok: true }) : json(401, { error: 'no' });
      json(404, {});
    });
  });
  await new Promise((done) => idp.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${idp.address().port}`;
  writeFileSync(join(tmp, 'oauth.json'), JSON.stringify({
    openapi: '3.0.3', info: { title: 'Guarded', version: '1' }, servers: [{ url: origin }], security: [{ sso: [] }],
    paths: { '/things': { get: { operationId: 'things', responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'object' } } } }, 401: { description: 'no', content: { 'application/json': { schema: { type: 'object' } } } } } } } },
    components: { securitySchemes: { sso: { type: 'oauth2', flows: { clientCredentials: { tokenUrl: `${origin}/token`, scopes: { read: 'Read' } }, 'x-kagger-ignored': {} } }, key: { type: 'apiKey', in: 'header', name: 'X-Key' } } },
  }));
  res = await run('verify', 'oauth.json', '--oauth', 'sso', '--client-id', 'robot', '--client-secret', 's3cret', '--scope', 'read', '--strict');
  check('verify --oauth signs in with client credentials', res.code === 0 && res.stdout.includes('ok       GET /things  → 200'), res.stdout + res.stderr);
  res = await run('verify', 'oauth.json', '--oauth', 'sso', '--client-id', 'robot', '--client-secret', 'wrong');
  check('a refused sign-in is explained', res.code === 2 && res.stderr.includes('Could not sign in for "sso"') && res.stderr.includes('invalid_client'), res.stderr);
  res = await run('verify', 'oauth.json', '--oauth', 'key', '--client-id', 'robot', '--client-secret', 'x');
  check('--oauth rejects a scheme that is not OAuth', res.code === 2 && res.stderr.includes('not an OAuth 2 or OpenID Connect scheme'), res.stderr);
  res = await run('verify', 'oauth.json', '--oauth', 'sso', '--client-id', 'robot');
  check('without a secret, the missing device flow is explained', res.code === 2 && res.stderr.includes('does not offer the device flow'), res.stderr);
  const withDevice = JSON.parse(readFileSync(join(tmp, 'oauth.json'), 'utf8'));
  withDevice.components.securitySchemes.sso.flows.deviceAuthorization = { deviceAuthorizationUrl: `${origin}/device`, tokenUrl: `${origin}/token`, scopes: {} };
  writeFileSync(join(tmp, 'oauth-device.json'), JSON.stringify(withDevice));
  res = await run('verify', 'oauth-device.json', '--oauth', 'sso', '--client-id', 'cli', '--strict');
  check('verify --oauth without a secret uses the device flow', res.code === 0 && res.stderr.includes('enter the code WDJB-MJHT') && res.stdout.includes('ok       GET /things  → 200') && polls === 2, res.stdout + res.stderr);
  idp.close();
}

// verify --key: every request proved with a key pair (signed, or a key-bound token with a proof)
{
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  writeFileSync(join(tmp, 'client.key'), pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  writeFileSync(join(tmp, 'client.pub'), pair.publicKey.export({ type: 'spki', format: 'pem' }));
  const proofs = [];
  const jwt = (token) => {
    const [head, body, signature] = String(token).split('.');
    try {
      return cryptoVerify('sha256', Buffer.from(`${head}.${body}`), { key: pair.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')) ? JSON.parse(Buffer.from(body, 'base64url').toString()) : null;
    } catch {
      return null;
    }
  };
  const api = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const json = (status, value) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
      const url = `http://127.0.0.1:${api.address().port}${request.url}`;
      if (request.url === '/oauth/token') return jwt(new URLSearchParams(body).get('client_assertion'))?.iss === 'occ_cli' ? json(200, { access_token: 'oca_cli', token_type: 'DPoP', expires_in: 600 }) : json(401, { error: 'invalid_client' });
      const input = request.headers['signature-input'];
      if (input) {
        const params = input.slice(input.indexOf('=') + 1);
        const covered = [...params.slice(1, params.indexOf(')')).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
        const lines = [...covered.map((name) => `"${name}": ${name === '@method' ? request.method : name === '@target-uri' ? url : request.headers[name]}`), `"@signature-params": ${params}`];
        const good = cryptoVerify('sha256', Buffer.from(lines.join('\n')), { key: pair.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(/=:(.*):$/.exec(request.headers.signature)[1], 'base64')) && params.includes('keyid="occ_cli"');
        proofs.push(good ? 'signature' : 'bad signature');
        return good ? json(200, { ok: true }) : json(401, { error: 'bad signature' });
      }
      const proof = jwt(request.headers.dpop);
      if (request.headers.authorization === 'DPoP oca_cli' && proof?.htm === request.method && proof.htu === url.split('?')[0]) {
        proofs.push('dpop');
        return json(200, { ok: true });
      }
      proofs.push('none');
      json(401, { error: 'no credential' });
    });
  });
  await new Promise((done) => api.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${api.address().port}`;
  const answers = { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'object' } } } }, 401: { description: 'no', content: { 'application/json': { schema: { type: 'object' } } } } };
  writeFileSync(join(tmp, 'signed.json'), JSON.stringify({
    openapi: '3.0.3', info: { title: 'Signed', version: '1' }, servers: [{ url: origin }], security: [{ Signature: [] }, { Token: [] }],
    paths: { '/jobs': { get: { operationId: 'jobs', parameters: [{ name: 'status', in: 'query', schema: { type: 'string' }, example: 'done' }], responses: answers } }, '/oauth/token': { post: { operationId: 'token', security: [], responses: answers } } },
    components: { securitySchemes: { Signature: { type: 'apiKey', in: 'header', name: 'Signature' }, Token: { type: 'http', scheme: 'DPoP' }, plain: { type: 'apiKey', in: 'header', name: 'X-Key' } } },
  }));
  res = await run('verify', 'signed.json', '--auth', 'Signature=occ_cli', '--key', 'Signature=client.key', '--strict');
  check('verify --key signs every request (RFC 9421)', res.code === 0 && res.stdout.includes('ok       GET /jobs  → 200') && proofs.at(-1) === 'signature', res.stdout + res.stderr + proofs);
  res = await run('verify', 'signed.json', '--auth', 'Token=occ_cli', '--key', 'Token=client.key', '--strict');
  check('verify --key uses a key-bound token with a proof for a DPoP scheme', res.code === 0 && res.stdout.includes('ok       GET /jobs  → 200') && proofs.at(-1) === 'dpop', res.stdout + res.stderr + proofs);
  res = await run('verify', 'signed.json', '--strict');
  check('without a key the same request is refused, which --strict reports', res.code === 1 && res.stdout.includes('→ 401') && proofs.at(-1) === 'none', res.stdout);
  res = await run('verify', 'signed.json', '--auth', 'Signature=occ_cli', '--key', 'Signature=client.pub');
  check('--key explains a public key given by mistake', res.code === 2 && res.stderr.includes('public key'), res.stderr);
  res = await run('verify', 'signed.json', '--key', 'Signature=client.key');
  check('--key needs the client id too', res.code === 2 && res.stderr.includes('--auth Signature=<client id>'), res.stderr);
  res = await run('verify', 'signed.json', '--auth', 'plain=x', '--key', 'plain=client.key');
  check('--key rejects a scheme that is not a key-pair scheme', res.code === 2 && res.stderr.includes('not a key-pair scheme'), res.stderr);
  api.close();
}

// mock
{
  const { proc, url, log } = await startServer(['mock', sample, '--port', '0']);
  if (!url) check('mock starts', false, log());
  else {
    let r = await fetch(`${url}v1/campsites/cs_1`);
    check('mock answers with an example from the spec', r.status === 200 && (await r.json()).name === 'Pine Ridge' && r.headers.get('access-control-allow-origin') === '*');
    r = await fetch(`${url}reservations`);
    check('mock asks for credentials where the spec does', r.status === 401);
    r = await fetch(`${url}reservations`, { method: 'POST', headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' }, body: '{}' });
    check('mock uses the documented success status', r.status === 201);
    r = await fetch(`${url}campsites/x`, { headers: { Prefer: 'code=404' } });
    check('mock honours Prefer: code', r.status === 404);
    r = await fetch(`${url}reservations`, { method: 'OPTIONS', headers: { Origin: 'http://localhost:3000', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' } });
    check('mock answers CORS preflights', r.status === 204 && r.headers.get('access-control-allow-origin') === 'http://localhost:3000' && r.headers.get('access-control-allow-headers') === 'authorization');
    r = await fetch(`${url}nowhere`);
    check('mock returns 404 for paths outside the spec', r.status === 404);
  }
  proc.kill();
}
{
  const { proc, url, log } = await startServer(['serve', sample, '--port', '0', '--mock']);
  if (!url) check('serve --mock starts', false, log());
  else {
    const html = await (await fetch(url)).text();
    const r = await fetch(`${url}_mock/campsites`);
    check('serve --mock serves docs and a mock, with the console pointed at it', html.includes('&quot;defaultServer&quot;:&quot;/_mock&quot;') && !html.includes('Kagger.mount') && r.status === 200 && Array.isArray((await r.json()).data));
  }
  proc.kill();
}

// serve
const child = spawn(process.execPath, [cli, 'serve', sample, '--port', '0', '--accent', '#e11d48'], { cwd: tmp });
const url = await new Promise((resolve, reject) => {
  let out = '';
  child.stdout.on('data', (d) => {
    out += d;
    const m = /http:\/\/localhost:\d+\//.exec(out);
    if (m) resolve(m[0]);
  });
  child.on('exit', () => reject(new Error(`serve exited early: ${out}`)));
  setTimeout(() => reject(new Error('serve did not start')), 8000);
}).catch((e) => e);
if (url instanceof Error) check('serve starts', false, url.message);
else {
  // Reached under another name (a page elsewhere pointing its own domain at 127.0.0.1), it refuses.
  const viaOtherName = (host) => new Promise((done) => httpRequest(url, { headers: { Host: host } }, (response) => { response.resume(); done(response.statusCode); }).end());
  check('serve answers only as localhost', (await viaOtherName('evil.example')) === 403 && (await viaOtherName(`localhost:${new URL(url).port}`)) === 200 && (await viaOtherName('127.0.0.1')) === 200, String(await viaOtherName('evil.example')));
  page = await renders(url);
  check('serve renders the docs', page.title === 'Trailhead API' && page.errors.length === 0);
  const html = await (await fetch(url)).text();
  check('serve applies --accent', html.includes('&quot;accentColor&quot;:&quot;#e11d48&quot;'));
}
child.kill();

await browser.close();
rmSync(tmp, { recursive: true, force: true });
process.exit(results.every(Boolean) ? 0 : 1);
