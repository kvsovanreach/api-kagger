#!/usr/bin/env node
// The Kagger command line: build static docs from a spec, or preview them locally.
import { createServer } from 'node:http';
import { access, copyFile, cp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import YAML from 'yaml';
import adapter from '../adapters/node/index.cjs';
import { bundleExternalRefs } from '../shared/external-refs.mjs';

const { kagger, renderHtml, readAsset } = adapter;

const HELP = `kagger — OpenAPI reference docs

Usage
  kagger build <spec>... [options] Write a static site you can host anywhere
  kagger serve <spec> [options]    Preview the docs on a local server
  kagger lint <spec> [options]     Report gaps that make the docs worse
  kagger mock <spec> [options]     Serve example responses from the spec
  kagger diff <old> <new> [options]  List what changed between two versions
  kagger run <spec> <collection> [options]  Run saved requests and check the responses
  kagger verify <spec> [options]   Call a running server and report where it departs from the spec
  kagger filter <spec> [options]   Print the spec without the endpoints an audience may not see
  kagger assets [dir] [options]    Copy the browser files (kagger.js, kagger.css, …) into a folder

<spec> is a path or URL to an OpenAPI document (JSON or YAML). Give build several
specs to put them in one site with a switcher between them.

Build options
  -o, --out <dir>        Output directory (default: kagger-docs)
      --single-file      Put everything in one index.html

Assets options (the folder defaults to ./kagger)
      --linked           Copy kagger.linked.css and the fonts/ folder instead of kagger.css and
                         kagger-khmer.css, for a Content-Security-Policy without font-src data:

Audience options (build, serve and filter)
      --roles <a,b>      Keep endpoints restricted with x-kagger-roles to these roles (repeatable)
      --show-internal    Keep endpoints marked x-internal
                         Without either, build and serve leave the spec as it is.

Serve options
  -p, --port <number>    Port to listen on (default: 4400)
      --mock             Also mock the API (under /_mock) and point the console at it

Mock options
  -p, --port <number>    Port to listen on (default: 4010)
      --allow-host <name>  Also answer requests addressed to this host name (serve and mock
                         answer only as localhost otherwise; repeatable)
      --delay <ms>       Wait this long before each response

Lint options
      --fail-on <level>  Exit with status 1 at this level or worse: error (default),
                         warning, info or never
      --format <name>    text (default), json, or github (annotations on the file in a pull request)
      --config <file>    Rules of your own (default: .kagger-lint.yaml, when present)
      --preset <name>    recommended (default), strict or minimal

Verify options
      --server <url>     The server to call (default: the spec's first server)
      --auth <key=value> A credential for a security scheme (repeatable)
      --oauth <scheme>   Sign in for an OAuth 2 or OpenID Connect scheme first; with
      --client-id <id>   --client-secret (or KAGGER_CLIENT_SECRET) as the client itself,
      --scope <name>     otherwise with a device code to approve in a browser
      --key <scheme=file>   Prove every request with a key pair: the private key (PKCS#8 PEM or
                         JWK) for a scheme that signs requests or uses DPoP. Give the client id
                         with --auth <scheme>=<client id>
      --param <name=value>  A value for a parameter the spec gives no example for (repeatable)
      --operation <id>   Only this endpoint: an operationId or "GET /path" (repeatable)
      --unsafe           Also call endpoints that change data (POST, PUT, PATCH, DELETE)
      --strict           Count a documented 4xx or 5xx answer as drift
      --timeout <ms>     Give up on a request after this long (default: 15000)
      --bail             Stop at the first problem
      --format <name>    text (default) or json

Run options (the collection is a file exported from the page's Requests dialog)
      --server <url>     Base URL to send the requests to (default: the spec's first server)
      --auth <key=value> A credential for a security scheme, e.g. bearerAuth=TOKEN (repeatable)
      --oauth, --client-id, --client-secret, --scope   Sign in first; see Verify options
      --key <scheme=file>   Prove every request with a key pair; see Verify options
      --var <name=value> A starting variable for {{name}} (repeatable)
      --bail             Stop at the first failing request
      --format <name>    text (default) or json

Diff options
      --format <name>    text (default), markdown (a changelog entry) or json
      --fail-on-breaking Exit with status 1 when a change would break clients

Content (build and serve)
      --page <file>      Add a Markdown guide page before the endpoints (repeatable).
                         Its title is the file's first heading.
      --previous <spec>  The previous version of the spec, to show what changed (build).
                         Repeat it, newest first, for a changelog across releases.

Appearance (build and serve)
      --title <text>     Name shown in the top bar
      --page-title <t>   The page's <title> (default: the API's title)
      --logo <url>       Your logo, shown in place of the Kagger mark
      --cobrand          Show your logo beside the Kagger mark ("Kagger × yours")
      --accent <color>   Brand colour, e.g. "#e11d48"
      --theme <name>     light, dark or auto
      --server <url>     Server selected on load
      --no-try-it        Read-only docs, without the request console

  -h, --help             Show this help
  -v, --version          Show the version
`;

class UsageError extends Error {}

function parse(argv) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: 'string', short: 'o', default: 'kagger-docs' },
        'single-file': { type: 'boolean', default: false },
        linked: { type: 'boolean', default: false },
        port: { type: 'string', short: 'p' },
        title: { type: 'string' },
        'page-title': { type: 'string' },
        logo: { type: 'string' },
        cobrand: { type: 'boolean', default: false },
        accent: { type: 'string' },
        theme: { type: 'string' },
        server: { type: 'string' },
        'no-try-it': { type: 'boolean', default: false },
        'fail-on': { type: 'string', default: 'error' },
        config: { type: 'string' },
        preset: { type: 'string' },
        mock: { type: 'boolean', default: false },
        page: { type: 'string', multiple: true },
        auth: { type: 'string', multiple: true },
        var: { type: 'string', multiple: true },
        bail: { type: 'boolean', default: false },
        param: { type: 'string', multiple: true },
        'allow-host': { type: 'string', multiple: true },
        roles: { type: 'string', multiple: true },
        'show-internal': { type: 'boolean', default: false },
        oauth: { type: 'string' },
        'client-id': { type: 'string' },
        key: { type: 'string', multiple: true },
        'client-secret': { type: 'string' },
        scope: { type: 'string', multiple: true },
        operation: { type: 'string', multiple: true },
        unsafe: { type: 'boolean', default: false },
        strict: { type: 'boolean', default: false },
        timeout: { type: 'string', default: '15000' },
        previous: { type: 'string', multiple: true },
        'fail-on-breaking': { type: 'boolean', default: false },
        delay: { type: 'string', default: '0' },
        format: { type: 'string', default: 'text' },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    });
  } catch (err) {
    throw new UsageError(err.message);
  }
}

const isUrl = (location) => /^https?:\/\//i.test(location);

const FETCH_TIMEOUT = 30_000;
const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;

/** Reads a spec or a file it references. Remote reads are bounded in time and size. */
async function readText(url) {
  if (url.startsWith('file:')) return readFile(fileURLToPath(url), 'utf8');
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT), headers: { Accept: 'application/json, application/yaml, text/yaml, */*' } });
  } catch (err) {
    throw new Error(err.name === 'TimeoutError' ? `no answer within ${FETCH_TIMEOUT / 1000} seconds` : (err.cause?.message ?? err.message));
  }
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  if (Number(res.headers.get('content-length')) > MAX_DOCUMENT_BYTES) throw new Error('the document is larger than 50 MB');
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.length;
    if (size > MAX_DOCUMENT_BYTES) throw new Error('the document is larger than 50 MB');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseText(text) {
  const trimmed = text.trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[') ? JSON.parse(trimmed) : YAML.parse(trimmed);
}

/**
 * Reads the spec and pulls in every file or URL it references, so the result
 * is one self-contained document.
 */
async function loadDocument(location) {
  const base = isUrl(location) ? location : pathToFileURL(resolve(location)).href;
  let text;
  try {
    text = await readText(base);
  } catch (err) {
    throw new UsageError(
      isUrl(location) ? `Could not load ${location} (${err.message}).` : `Could not read the spec file "${location}".`,
    );
  }
  if (!text.trim()) throw new UsageError('The spec is empty.');
  let document;
  try {
    document = parseText(text);
  } catch (err) {
    throw new UsageError(`The spec is not valid JSON or YAML: ${err.message}`);
  }
  if (!document || typeof document !== 'object' || !(document.openapi || document.swagger)) {
    throw new UsageError('That does not look like an OpenAPI document (no "openapi" field).');
  }
  const { documents, problems } = await bundleExternalRefs(document, base, { fetchText: readText, parse: parseText });
  for (const problem of problems) console.warn(`warning: ${problem}`);
  return { title: document.info?.title || 'API', document, text, externalDocuments: documents.length };
}

/** The audience named on the command line, or null when the spec is to be left as it is. */
function audienceOf(values, always = false) {
  const roles = (values.roles ?? []).flatMap((entry) => entry.split(',')).map((role) => role.trim()).filter(Boolean);
  return always || roles.length || values['show-internal'] ? { roles, showInternal: values['show-internal'] } : null;
}

/** loadDocument, then without what the audience may not see. */
async function loadForAudience(location, values) {
  const loaded = await loadDocument(location);
  const audience = audienceOf(values);
  return audience ? { ...loaded, document: adapter.filterSpec(loaded.document, audience) } : loaded;
}

async function filter(specLocation, values) {
  if (!['text', 'json', 'yaml'].includes(values.format)) throw new UsageError('--format must be json or yaml.');
  const { document } = await loadDocument(specLocation);
  const filtered = adapter.filterSpec(document, audienceOf(values, true));
  console.log(values.format === 'yaml' ? YAML.stringify(filtered).trimEnd() : JSON.stringify(filtered, null, 2));
}

function mountOptions(values) {
  if (values.theme && !['light', 'dark', 'auto'].includes(values.theme)) {
    throw new UsageError('--theme must be light, dark or auto.');
  }
  const options = {
    title: values.title,
    logo: values.logo,
    logoLayout: values.cobrand ? 'cobrand' : undefined,
    accentColor: values.accent,
    theme: values.theme,
    defaultServer: values.server,
    tryIt: values['no-try-it'] ? false : undefined,
  };
  return Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
}

/** Reads the --page files: the first heading becomes the title, the rest the content. */
async function loadPages(values) {
  const pages = [];
  for (const file of values.page ?? []) {
    let text;
    try {
      text = await readFile(resolve(file), 'utf8');
    } catch {
      throw new UsageError(`Could not read the page file "${file}".`);
    }
    const heading = /^\s*#\s+(.+?)\s*$/m.exec(text);
    pages.push({
      title: heading ? heading[1] : basename(file).replace(/\.(md|markdown|txt)$/i, ''),
      content: heading ? text.replace(heading[0], '').trim() : text.trim(),
    });
  }
  return pages.length ? { pages } : {};
}

async function build(specLocations, values) {
  const loaded = [];
  for (const location of specLocations) loaded.push(await loadForAudience(location, values));
  const { title, document } = loaded[0];
  const externalDocuments = loaded.reduce((n, l) => n + l.externalDocuments, 0);
  // Several specs become one site with a switcher; names are "Title version", made unique.
  const names = new Set();
  const specs = loaded.map((l) => {
    let name = [l.title, l.document.info?.version].filter(Boolean).join(' ');
    for (let n = 2; names.has(name); n++) name = `${[l.title, l.document.info?.version].filter(Boolean).join(' ')} (${n})`;
    names.add(name);
    return { name, spec: l.document };
  });
  const content = {
    ...(loaded.length > 1 ? { specs } : { spec: document }),
    ...(await loadPages(values)),
    ...(values.previous?.length ? { previous: await Promise.all(values.previous.map(async (location) => (await loadDocument(location)).document)) } : {}),
  };
  const out = resolve(values.out);
  const js = readAsset('kagger.js');
  const css = readAsset('kagger.css');
  const khmerCss = readAsset('kagger-khmer.css');
  await mkdir(out, { recursive: true });

  // The spec is inlined so the page also works when opened straight from disk.
  const html = renderHtml({
    pageTitle: values['page-title'] ?? `${title} reference`,
    options: { ...mountOptions(values), ...content },
    inlineScript: true,
    // One file has nowhere to fetch the Khmer glyphs from, so they go in too.
    inline: values['single-file'] ? { js: js.toString('utf8'), css: css.toString('utf8') + khmerCss.toString('utf8') } : undefined,
  });
  await writeFile(join(out, 'index.html'), html);
  const written = ['index.html'];
  if (!values['single-file']) {
    await writeFile(join(out, 'kagger.js'), js);
    await writeFile(join(out, 'kagger.css'), css);
    await writeFile(join(out, 'kagger-khmer.css'), khmerCss);
    written.push('kagger.js', 'kagger.css', 'kagger-khmer.css');
  }
  const bundled = externalDocuments ? ` (bundled ${externalDocuments} referenced ${externalDocuments === 1 ? 'file' : 'files'})` : '';
  const what = loaded.length > 1 ? `${loaded.length} APIs` : `"${title}"`;
  console.log(`Built docs for ${what}${bundled} in ${out}\n  ${written.join('\n  ')}`);
}

async function serve(specLocation, values) {
  const port = Number(values.port ?? 4400);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError('--port must be a number between 0 and 65535.');
  const { title } = await loadDocument(specLocation);
  const mockHandler = values.mock ? await createMockHandler(specLocation, values, '/_mock') : null;
  const docs = kagger({
    ...mountOptions(values),
    ...(await loadPages(values)),
    ...(mockHandler ? { defaultServer: '/_mock' } : {}),
    pageTitle: values['page-title'] ?? `${title} reference`,
    // Re-read on every request so edits (to the spec or the files it references) show up on refresh.
    spec: async () => (await loadForAudience(specLocation, values)).document,
  });
  const handler = (req, res) => (mockHandler && req.url.startsWith('/_mock') ? mockHandler(req, res) : docs(req, res));
  listen(handler, port, (actual) => {
    console.log(`Serving docs for "${title}" (${basename(specLocation)}) at http://localhost:${actual}/`);
    if (mockHandler) console.log(`Mock API at http://localhost:${actual}/_mock (selected in the console)`);
  }, values['allow-host']);
}

/**
 * serve and mock listen on this machine only, but a web page elsewhere can still reach them by
 * pointing a domain of its own at 127.0.0.1 (DNS rebinding). Requests that arrive under any
 * other name than localhost are refused, unless that name was allowed with --allow-host.
 */
function localOnly(handler, allowed = []) {
  const names = new Set(['localhost', '127.0.0.1', '[::1]', ...allowed.map((name) => name.toLowerCase())]);
  return (req, res) => {
    const host = String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
    if (names.has(host)) return handler(req, res);
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`This server only answers as localhost. To reach it as "${host.replace(/[^a-z0-9.\-[\]:]/g, '')}", start it with --allow-host.\n`);
  };
}

function listen(handler, port, onReady, allowedHosts) {
  const server = createServer(localOnly(handler, allowedHosts));
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Pick another with --port.` : err.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => onReady(server.address().port));
}

/**
 * A request handler that answers from the spec's examples. The spec is read
 * again when the file changes, so edits show without a restart. Every response
 * allows cross-origin calls, so a front end on another port can use it.
 */
async function createMockHandler(specLocation, values, prefix = '') {
  const delay = Number(values.delay);
  if (!Number.isFinite(delay) || delay < 0) throw new UsageError('--delay must be a number of milliseconds.');
  const core = await loadCore();
  const build = async () => core.buildModel(core.parseSpec(JSON.stringify((await loadDocument(specLocation)).document)), 'http://localhost/');
  let model = await build();
  let stamp = isUrl(specLocation) ? 0 : (await stat(resolve(specLocation))).mtimeMs;

  return async (req, res) => {
    if (!isUrl(specLocation)) {
      const now = (await stat(resolve(specLocation)).catch(() => null))?.mtimeMs ?? stamp;
      if (now !== stamp) {
        stamp = now;
        model = await build().catch((err) => (console.warn(`warning: could not reload the spec (${err.message}); still serving the previous version.`), model));
      }
    }
    const cors = {
      'Access-Control-Allow-Origin': req.headers.origin ?? '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*',
      'Access-Control-Expose-Headers': '*',
    };
    if (req.method === 'OPTIONS' && req.headers['access-control-request-method']) {
      res.writeHead(204, cors).end();
      return;
    }
    req.resume(); // the body is not needed to pick an example
    const url = req.url.slice(prefix.length) || '/';
    const response = core.mockResponse(model, { method: req.method, url, headers: req.headers });
    if (delay) await new Promise((done) => setTimeout(done, delay));
    res.writeHead(response.status, { ...cors, ...response.headers });
    res.end(req.method === 'HEAD' ? undefined : response.body);
    // The path comes from the network: keep control characters out of the terminal.
    console.log(`${req.method} ${url.replace(/[\u0000-\u001f\u007f-\u009f]/g, '?')} → ${response.status}${response.operation ? '' : ' (no matching endpoint)'}`);
  };
}

async function mock(specLocation, values) {
  const port = Number(values.port ?? 4010);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError('--port must be a number between 0 and 65535.');
  const { title } = await loadDocument(specLocation);
  const handler = await createMockHandler(specLocation, values);
  listen(handler, port, (actual) => {
    console.log(`Mocking "${title}" (${basename(specLocation)}) at http://localhost:${actual}/`);
    console.log('Send "Prefer: code=404" to get a documented status, or "Prefer: example=<name>" for a named example.');
  }, values['allow-host']);
}

/** The browser-free core (parsing, linting, examples), built by `npm run build`. */
async function loadCore() {
  try {
    return await import('../dist/node/core.mjs');
  } catch {
    throw new Error('dist/node/core.mjs is missing. Run "npm run build" in the api-kagger package first.');
  }
}

const LEVELS = ['error', 'warning', 'info'];
const LINT_CONFIG_NAMES = ['.kagger-lint.yaml', '.kagger-lint.yml', '.kagger-lint.json'];

/** Reads --config, or a .kagger-lint file in the working directory when there is one. */
async function loadLintConfig(core, values) {
  let file = values.config;
  if (!file) {
    for (const name of LINT_CONFIG_NAMES) {
      try {
        await access(name);
        file = name;
        break;
      } catch {
        // Not there; try the next name.
      }
    }
  }
  let config = {};
  if (file) {
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch {
      throw new UsageError(`Could not read the lint config "${file}".`);
    }
    try {
      config = parseText(text) ?? {};
    } catch (err) {
      throw new UsageError(`The lint config "${file}" is not valid JSON or YAML: ${err.message}`);
    }
    const problems = core.checkLintConfig(config);
    if (problems.length) throw new UsageError(`The lint config "${file}" has problems:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }
  if (values.preset) {
    if (!['recommended', 'strict', 'minimal'].includes(values.preset)) throw new UsageError('--preset must be recommended, strict or minimal.');
    config = { ...config, extends: values.preset };
  }
  return config;
}

async function lint(specLocation, values) {
  const failOn = values['fail-on'];
  if (![...LEVELS, 'never'].includes(failOn)) throw new UsageError('--fail-on must be error, warning, info or never.');
  if (!['text', 'json', 'github'].includes(values.format)) throw new UsageError('--format must be text, json or github.');
  const core = await loadCore();
  const config = await loadLintConfig(core, values);
  const { document, text } = await loadDocument(specLocation);
  // parseSpec also converts Swagger 2.0, so every format is linted the same way.
  const report = core.lintSpec(core.parseSpec(JSON.stringify(document)), undefined, config);
  // Say where in the file each finding is, so an editor or a CI annotation can point at it.
  const locate = core.createLocator(text);
  for (const issue of report.issues) issue.line = locate?.(issue.pointer).line;

  if (values.format === 'json') console.log(JSON.stringify(report, null, 2));
  else if (values.format === 'github') {
    // Workflow commands: GitHub shows each finding on the line of the file it is about.
    const level = { error: 'error', warning: 'warning', info: 'notice' };
    const data = (text) => String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    const property = (text) => data(text).replace(/:/g, '%3A').replace(/,/g, '%2C');
    for (const issue of report.issues) {
      const where = isUrl(specLocation) ? '' : `file=${property(specLocation)},line=${issue.line ?? 1},`;
      console.log(`::${level[issue.severity]} ${where}title=${property(`${issue.rule}: ${issue.where}`)}::${data(issue.message)}`);
    }
    console.log(`${basename(specLocation)}: ${core.summarize(report.counts)}`);
  } else {
    const mark = { error: 'error  ', warning: 'warning', info: 'info   ' };
    for (const issue of report.issues) console.log(`${mark[issue.severity]}  ${issue.where}${issue.line ? `  (line ${issue.line})` : ''}\n         ${issue.message}  [${issue.rule}]`);
    console.log(`${report.issues.length ? '\n' : ''}${basename(specLocation)}: ${core.summarize(report.counts)}`);
  }
  const failing = failOn === 'never' ? [] : LEVELS.slice(0, LEVELS.indexOf(failOn) + 1);
  if (failing.some((level) => report.counts[level] > 0)) process.exitCode = 1;
}

async function diff(oldLocation, newLocation, values) {
  if (!['text', 'markdown', 'json'].includes(values.format)) throw new UsageError('--format must be text, markdown or json.');
  const core = await loadCore();
  const model = async (location) => core.buildModel(core.parseSpec(JSON.stringify((await loadDocument(location)).document)), 'http://localhost/');
  const report = core.diffModels(await model(oldLocation), await model(newLocation));

  if (values.format === 'json') console.log(JSON.stringify(report, null, 2));
  else if (values.format === 'markdown') process.stdout.write(core.renderChangelog(report));
  else {
    const mark = { breaking: 'BREAKING  ', deprecated: 'deprecated', changed: 'changed   ', added: 'added     ' };
    for (const change of report.changes) console.log(`${mark[change.kind]}  ${change.where}\n            ${change.message}`);
    console.log(`${report.changes.length ? '\n' : ''}${report.from || '?'} → ${report.to || '?'}: ${core.summarizeDiff(report.counts)}`);
  }
  if (values['fail-on-breaking'] && report.counts.breaking) process.exitCode = 1;
}

const pairs = (list, flag) =>
  Object.fromEntries(
    (list ?? []).map((item) => {
      const at = item.indexOf('=');
      if (at < 1) throw new UsageError(`${flag} takes name=value, got "${item}".`);
      return [item.slice(0, at), item.slice(at + 1)];
    }),
  );

/**
 * The credentials for run and verify: --auth pairs, plus a token fetched for --oauth <scheme>.
 * With a client secret the client signs in as itself; without one, the device flow prints a
 * code to approve in a browser.
 */
async function credentials(core, model, values) {
  const auth = pairs(values.auth, '--auth');
  if (!values.oauth) return auth;
  const clientId = values['client-id'] ?? process.env.KAGGER_CLIENT_ID;
  const clientSecret = values['client-secret'] ?? process.env.KAGGER_CLIENT_SECRET;
  if (!clientId) throw new UsageError('--oauth needs --client-id (or KAGGER_CLIENT_ID).');
  try {
    auth[values.oauth] = await core.oauthTokenFor(model, values.oauth, {
      clientId,
      clientSecret,
      scopes: values.scope,
      onDevicePrompt: (prompt) => console.error(`To sign in, open ${prompt.verificationUriComplete ?? prompt.verificationUri} and enter the code ${prompt.userCode}\nWaiting for approval…`),
    });
  } catch (err) {
    throw new UsageError(`Could not sign in for "${values.oauth}": ${err.message}`);
  }
  return auth;
}

/**
 * For a key-pair scheme (--key scheme=private-key-file, with --auth scheme=client-id): how to
 * send a request so that it is signed, or carries a key-bound token and a proof. Returns
 * undefined when no key was given, and requests then go out as they are.
 */
async function keyPairSender(core, model, values, auth, serverUrl) {
  const files = pairs(values.key, '--key');
  const names = Object.keys(files);
  if (!names.length) return undefined;
  if (names.length > 1) throw new UsageError('Give one --key: every request is proved with the same key pair.');
  const scheme = model.securitySchemes.find((s) => s.key === names[0]);
  if (!scheme) throw new UsageError(`The spec has no security scheme named "${names[0]}". It has: ${model.securitySchemes.map((s) => s.key).join(', ') || 'none'}.`);
  if (!scheme.keyPair) throw new UsageError(`"${names[0]}" is not a key-pair scheme. Kagger recognises an apiKey in the Signature header, an http scheme named DPoP, or x-kagger-key-pair.`);
  const clientId = auth[names[0]];
  if (!clientId) throw new UsageError(`--key ${names[0]}=… also needs the client id: --auth ${names[0]}=<client id>`);
  let text;
  try {
    text = await readFile(resolve(files[names[0]]), 'utf8');
  } catch {
    throw new UsageError(`Could not read the private key file "${files[names[0]]}".`);
  }
  let key;
  try {
    key = await core.importSigningKey(text);
  } catch (err) {
    throw new UsageError(`${files[names[0]]}: ${err.message}`);
  }
  return async (request, signal) => core.sendRequest(await core.proveWithKeyPair(request, scheme, clientId, key, serverUrl), signal ? { signal } : {});
}

async function runSaved(specLocation, collectionLocation, values) {
  if (!['text', 'json'].includes(values.format)) throw new UsageError('--format must be text or json.');
  const core = await loadCore();
  const model = core.buildModel(core.parseSpec(JSON.stringify((await loadDocument(specLocation)).document)), isUrl(specLocation) ? specLocation : 'http://localhost/');
  let text;
  try {
    text = await readFile(resolve(collectionLocation), 'utf8');
  } catch {
    throw new UsageError(`Could not read the collection file "${collectionLocation}".`);
  }
  let imported;
  try {
    imported = core.importFromText(text, model.operations);
  } catch (err) {
    throw new UsageError(err.message);
  }
  for (const skipped of imported.skipped) console.warn(`warning: skipped ${skipped} (no matching endpoint in the spec)`);
  const serverUrl = (values.server ?? model.servers[0]?.url ?? '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(serverUrl)) throw new UsageError('Say where to send the requests with --server https://…');

  const text_ = values.format === 'text';
  const auth = await credentials(core, model, values);
  const report = await core.runCollection(imported.added, {
    model,
    serverUrl,
    auth,
    send: await keyPairSender(core, model, values, auth, serverUrl),
    variables: pairs(values.var, '--var'),
    bail: values.bail,
    onStep: (step) => {
      if (!text_) return;
      console.log(`${step.ok ? 'ok  ' : 'FAIL'}  ${step.name}  ${step.method} ${step.url}${step.status ? `  → ${step.status} in ${step.ms} ms` : ''}`);
      if (step.error) console.log(`        ${step.error}`);
      for (const check of step.checks) if (!check.ok) console.log(`        ${check.label}: ${check.detail}`);
    },
  });
  if (text_) console.log(`\n${report.passed} passed, ${report.failed} failed`);
  else console.log(JSON.stringify(report, null, 2));
  if (report.failed) process.exitCode = 1;
}

async function verify(specLocation, values) {
  if (!['text', 'json'].includes(values.format)) throw new UsageError('--format must be text or json.');
  const timeout = Number(values.timeout);
  if (!Number.isFinite(timeout) || timeout <= 0) throw new UsageError('--timeout must be a number of milliseconds.');
  const core = await loadCore();
  const model = core.buildModel(core.parseSpec(JSON.stringify((await loadDocument(specLocation)).document)), isUrl(specLocation) ? specLocation : 'http://localhost/');
  const serverUrl = (values.server ?? model.servers[0]?.url ?? '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(serverUrl)) throw new UsageError('Say which server to call with --server https://…');

  const text = values.format === 'text';
  const mark = { ok: 'ok     ', drift: 'DRIFT  ', skipped: 'skipped', error: 'ERROR  ' };
  const auth = await credentials(core, model, values);
  const report = await core.verifyServer({
    model,
    serverUrl,
    auth,
    send: await keyPairSender(core, model, values, auth, serverUrl),
    params: pairs(values.param, '--param'),
    only: values.operation,
    unsafe: values.unsafe,
    strict: values.strict,
    bail: values.bail,
    timeout,
    onResult: (result) => {
      if (!text) return;
      console.log(`${mark[result.outcome]}  ${result.method} ${result.path}${result.status ? `  → ${result.status} in ${result.ms} ms` : ''}`);
      if (result.outcome !== 'ok') console.log(`         ${result.detail}`);
      for (const issue of result.issues) console.log(`         ${issue.path}: ${issue.message}`);
    },
  });
  if (values.operation?.length && !report.results.length) throw new UsageError(`No endpoint matches --operation ${values.operation.join(', ')}.`);
  if (text) {
    const { ok, drift, skipped, error } = report.counts;
    console.log(`\n${serverUrl}: ${ok} match the spec, ${drift} drifted, ${error} could not be reached, ${skipped} skipped`);
  } else console.log(JSON.stringify(report, null, 2));
  if (report.counts.drift || report.counts.error) process.exitCode = 1;
}

/**
 * Copies the files a page loads into a folder of the caller's, so a project that serves them
 * itself need not reach into node_modules. They belong together in one folder: kagger.js finds
 * kagger-khmer.css beside itself.
 */
async function assets(dir, values) {
  const from = fileURLToPath(new URL('../dist/lib/', import.meta.url));
  const out = resolve(dir);
  const files = ['kagger.js', ...(values.linked ? ['kagger.linked.css'] : ['kagger.css', 'kagger-khmer.css']), 'kagger.svg'];
  try {
    await access(join(from, 'kagger.js'));
  } catch {
    throw new UsageError('The browser files have not been built. From a checkout, run "npm run build:lib" first.');
  }
  await mkdir(out, { recursive: true });
  for (const file of files) await copyFile(join(from, file), join(out, file));
  if (values.linked) await cp(join(from, 'fonts'), join(out, 'fonts'), { recursive: true });
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  console.log(`Copied Kagger ${pkg.version} to ${out}: ${[...files, ...(values.linked ? ['fonts/'] : [])].join(', ')}`);
  console.log('Serve them from one folder, and copy again after upgrading api-kagger.');
}

const COMMANDS = { build, serve, lint, mock, diff, run: runSaved, verify, filter };

async function main() {
  const { values, positionals } = parse(process.argv.slice(2));
  if (values.version) {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    return console.log(pkg.version);
  }
  const [command, spec, ...extra] = positionals;
  if (values.help || !command) return console.log(HELP);
  if (command === 'assets') {
    if (extra.length) throw new UsageError(`Unexpected argument "${extra[0]}".`);
    return assets(spec ?? 'kagger', values);
  }
  if (!COMMANDS[command]) throw new UsageError(`Unknown command "${command}".`);
  if (!spec) throw new UsageError(`Tell me which spec to ${command}: kagger ${command} openapi.yaml`);
  if (command === 'run') {
    if (extra.length !== 1) throw new UsageError('run needs a spec and a collection: kagger run openapi.yaml requests.json');
    return runSaved(spec, extra[0], values);
  }
  if (command === 'diff') {
    if (extra.length !== 1) throw new UsageError('diff needs two specs: kagger diff old.yaml new.yaml');
    return diff(spec, extra[0], values);
  }
  if (command === 'build') return build([spec, ...extra], values);
  if (extra.length) throw new UsageError(`Unexpected argument "${extra[0]}".`);
  await COMMANDS[command](spec, values);
}

main().catch((err) => {
  if (err instanceof UsageError) {
    console.error(`${err.message}\nRun "kagger --help" for usage.`);
    process.exit(2);
  }
  console.error(err.message);
  process.exit(1);
});
