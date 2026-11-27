#!/usr/bin/env node
// The Kagger command line: build static docs from a spec, or preview them locally.
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import adapter from '../adapters/node/index.cjs';

const { kagger, renderHtml, readAsset } = adapter;

const HELP = `kagger — OpenAPI reference docs

Usage
  kagger build <spec> [options]    Write a static site you can host anywhere
  kagger serve <spec> [options]    Preview the docs on a local server

<spec> is a path or URL to an OpenAPI document (JSON or YAML).

Build options
  -o, --out <dir>        Output directory (default: kagger-docs)
      --single-file      Put everything in one index.html

Serve options
  -p, --port <number>    Port to listen on (default: 4400)

Appearance (both commands)
      --title <text>     Name shown in the top bar
      --page-title <t>   The page's <title> (default: the API's title)
      --logo <url>       Logo image shown next to the title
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
        port: { type: 'string', short: 'p', default: '4400' },
        title: { type: 'string' },
        'page-title': { type: 'string' },
        logo: { type: 'string' },
        accent: { type: 'string' },
        theme: { type: 'string' },
        server: { type: 'string' },
        'no-try-it': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    });
  } catch (err) {
    throw new UsageError(err.message);
  }
}

async function loadSpec(location) {
  if (/^https?:\/\//i.test(location)) {
    const res = await fetch(location).catch(() => {
      throw new UsageError(`Could not reach ${location}.`);
    });
    if (!res.ok) throw new UsageError(`Loading ${location} failed with ${res.status} ${res.statusText}.`);
    return res.text();
  }
  try {
    return await readFile(resolve(location), 'utf8');
  } catch {
    throw new UsageError(`Could not read the spec file "${location}".`);
  }
}

/** A light sanity check so obviously wrong input fails here rather than in the browser. */
function describeSpec(text) {
  const trimmed = text.trim();
  if (!trimmed) throw new UsageError('The spec is empty.');
  let json;
  if (trimmed.startsWith('{')) {
    try {
      json = JSON.parse(trimmed);
    } catch (err) {
      throw new UsageError(`The spec is not valid JSON: ${err.message}`);
    }
  }
  const title = json ? json.info?.title : /^\s{2,}title:\s*["']?(.+?)["']?\s*$/m.exec(trimmed)?.[1];
  const looksRight = json ? Boolean(json.openapi || json.swagger) : /^(openapi|swagger)\s*:/m.test(trimmed);
  if (!looksRight) throw new UsageError('That does not look like an OpenAPI document (no "openapi" field).');
  return { title: title || 'API', document: json ?? text };
}

function mountOptions(values) {
  if (values.theme && !['light', 'dark', 'auto'].includes(values.theme)) {
    throw new UsageError('--theme must be light, dark or auto.');
  }
  const options = {
    title: values.title,
    logo: values.logo,
    accentColor: values.accent,
    theme: values.theme,
    defaultServer: values.server,
    tryIt: values['no-try-it'] ? false : undefined,
  };
  return Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
}

async function build(specLocation, values) {
  const { title, document } = describeSpec(await loadSpec(specLocation));
  const out = resolve(values.out);
  const js = readAsset('kagger.js');
  const css = readAsset('kagger.css');
  await mkdir(out, { recursive: true });

  // The spec is inlined so the page also works when opened straight from disk.
  const html = renderHtml({
    pageTitle: values['page-title'] ?? `${title} reference`,
    options: { ...mountOptions(values), spec: document },
    inline: values['single-file'] ? { js: js.toString('utf8'), css: css.toString('utf8') } : undefined,
  });
  await writeFile(join(out, 'index.html'), html);
  const written = ['index.html'];
  if (!values['single-file']) {
    await writeFile(join(out, 'kagger.js'), js);
    await writeFile(join(out, 'kagger.css'), css);
    written.push('kagger.js', 'kagger.css');
  }
  console.log(`Built docs for "${title}" in ${out}\n  ${written.join('\n  ')}`);
}

async function serve(specLocation, values) {
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError('--port must be a number between 0 and 65535.');
  const { title } = describeSpec(await loadSpec(specLocation));
  const handler = kagger({
    ...mountOptions(values),
    pageTitle: values['page-title'] ?? `${title} reference`,
    // Re-read on every request so edits show up on refresh.
    spec: () => loadSpecSync(specLocation),
  });
  const isUrl = /^https?:\/\//i.test(specLocation);
  let latest = await loadSpec(specLocation);
  function loadSpecSync() {
    if (!isUrl) loadSpec(specLocation).then((text) => (latest = text), () => {});
    return latest;
  }
  const server = createServer(handler);
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Pick another with --port.` : err.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Serving docs for "${title}" (${basename(specLocation)}) at http://localhost:${server.address().port}/`);
  });
}

async function main() {
  const { values, positionals } = parse(process.argv.slice(2));
  if (values.version) {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    return console.log(pkg.version);
  }
  const [command, spec, ...extra] = positionals;
  if (values.help || !command) return console.log(HELP);
  if (command !== 'build' && command !== 'serve') throw new UsageError(`Unknown command "${command}".`);
  if (!spec) throw new UsageError(`Tell me which spec to ${command}: kagger ${command} openapi.yaml`);
  if (extra.length) throw new UsageError(`Unexpected argument "${extra[0]}".`);
  await (command === 'build' ? build(spec, values) : serve(spec, values));
}

main().catch((err) => {
  if (err instanceof UsageError) {
    console.error(`${err.message}\nRun "kagger --help" for usage.`);
    process.exit(2);
  }
  console.error(err.message);
  process.exit(1);
});
