// Tests the Node adapters against real servers. Usage: `npm run build:lib && npm run test:adapters`.
import { createServer, get as httpGet } from 'node:http';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import express from 'express';
import Fastify from 'fastify';
import { kaggerFastify } from 'api-kagger/fastify';
import { kagger, renderHtml } from 'api-kagger/express';

const require = createRequire(import.meta.url);
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const listen = (handler) =>
  new Promise((resolve) => {
    const server = createServer(handler).listen(0, '127.0.0.1', () =>
      resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }),
    );
  });
const document = { openapi: '3.0.3', info: { title: 'Adapter test </script>', version: '1' }, paths: {} };

// ── Express ──
{
  const app = express();
  app.use('/docs', kagger({ spec: document, title: 'Acme </script><b>', pageTitle: 'Acme <API>' }));
  app.use('/ref', kagger({ url: '/static/openapi.yaml', tryIt: false }));
  app.get('/health', (_req, res) => res.send('ok'));
  const server = await listen(app);

  let res = await fetch(`${server.url}/docs`);
  let html = await res.text();
  check('express: serves the page at the mount path', res.status === 200 && res.headers.get('content-type').startsWith('text/html'));
  check('express: asset URLs are absolute to the mount', html.includes('href="/docs/kagger.css"') && html.includes('src="/docs/kagger.js"'));
  check('express: spec option points the page at <mount>/openapi.json', html.includes('"url":"/docs/openapi.json"'));
  check('express: options cannot break out of the script tag', !html.includes('</script><b>') && html.includes('\\u003c/script>'));
  check('express: page title is HTML-escaped', html.includes('<title>Acme &lt;API&gt;</title>'));

  res = await fetch(`${server.url}/docs/`);
  check('express: trailing slash works too', res.status === 200);
  res = await fetch(`${server.url}/docs/kagger.js`);
  check('express: serves kagger.js', res.status === 200 && res.headers.get('content-type').startsWith('text/javascript') && (await res.text()).includes('Kagger'));
  res = await fetch(`${server.url}/docs/kagger.css`);
  check('express: serves kagger.css', res.status === 200 && res.headers.get('content-type').startsWith('text/css'));
  res = await fetch(`${server.url}/docs/openapi.json`);
  check('express: serves the spec', res.status === 200 && (await res.json()).info.title === document.info.title);
  res = await fetch(`${server.url}/docs/nope`);
  check('express: unknown paths fall through', res.status === 404);

  // Compression, validators and headers. fetch would decompress, so ask for the raw bytes.
  const raw = (path, headers) =>
    new Promise((resolve) => {
      httpGet(`${server.url}${path}`, { headers }, (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
      });
    });
  const plain = await raw('/docs/kagger.js', {});
  const brotli = await raw('/docs/kagger.js', { 'accept-encoding': 'gzip, deflate, br' });
  const gzip = await raw('/docs/kagger.js', { 'accept-encoding': 'gzip' });
  const refused = await raw('/docs/kagger.js', { 'accept-encoding': 'br;q=0, gzip;q=0' });
  check('express: assets are compressed for clients that accept it', brotli.headers['content-encoding'] === 'br' && gzip.headers['content-encoding'] === 'gzip' && !plain.headers['content-encoding'] && !refused.headers['content-encoding'] && brotli.body.length < plain.body.length / 3 && brotliDecompressSync(brotli.body).equals(plain.body) && gunzipSync(gzip.body).equals(plain.body), `${plain.body.length} → br ${brotli.body.length}, gzip ${gzip.body.length}`);
  const again = await raw('/docs/kagger.js', { 'accept-encoding': 'br', 'if-none-match': brotli.headers.etag });
  check('express: an unchanged asset is answered with 304', again.status === 304 && again.body.length === 0 && brotli.headers.etag !== gzip.headers.etag && brotli.headers.vary === 'Accept-Encoding');
  const pageHeaders = (await raw('/docs', {})).headers;
  check('express: responses forbid content sniffing', pageHeaders['x-content-type-options'] === 'nosniff' && plain.headers['x-content-type-options'] === 'nosniff');
  res = await fetch(`${server.url}/health`);
  check('express: other routes are untouched', (await res.text()) === 'ok');

  // audience: what a visitor may not see is removed from the document that is served.
  const guarded = {
    openapi: '3.0.3', info: { title: 'Guarded', version: '1' },
    paths: {
      '/open': { get: { operationId: 'open', responses: { 200: { description: 'ok' } } } },
      '/refunds': { post: { operationId: 'refund', 'x-kagger-roles': ['support'], responses: { 200: { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Refund' } } } } } } },
      '/debug': { get: { operationId: 'debug', 'x-internal': true, responses: { 200: { description: 'ok' } } } },
    },
    components: { schemas: { Refund: { type: 'object' } } },
  };
  const gated = express();
  gated.use('/docs', kagger({ spec: guarded, audience: (req) => ({ roles: String(req.headers['x-role'] ?? '').split(',').filter(Boolean) }) }));
  gated.use('/static', kagger({ spec: JSON.stringify(guarded), audience: { showInternal: true } }));
  const gate = await listen(gated);
  res = await fetch(`${gate.url}/docs/openapi.json`);
  let served = await res.text();
  check('express: audience removes hidden endpoints and their schemas from the served spec', Object.keys(JSON.parse(served).paths).join() === '/open' && !served.includes('Refund') && !served.includes('debug') && res.headers.get('cache-control') === 'private, no-store', served);
  served = await (await fetch(`${gate.url}/docs/openapi.json`, { headers: { 'x-role': 'support' } })).text();
  check('express: audience can be decided per request', Object.keys(JSON.parse(served).paths).join() === '/open,/refunds' && served.includes('Refund') && !served.includes('x-kagger-roles'));
  served = await (await fetch(`${gate.url}/static/openapi.json`)).text();
  check('express: a fixed audience works with a JSON string spec', Object.keys(JSON.parse(served).paths).join() === '/open,/debug');
  let whyRefused = '';
  try {
    kagger({ url: '/openapi.json', audience: { roles: [] } });
  } catch (err) {
    whyRefused = err.message;
  }
  check('express: audience without spec is refused with a reason', whyRefused.includes('needs `spec`'));
  gate.close();

  html = await (await fetch(`${server.url}/ref`)).text();
  check('express: url option is passed through', html.includes('"url":"/static/openapi.yaml"') && html.includes('"tryIt":false'));
  res = await fetch(`${server.url}/ref/openapi.json`);
  check('express: no spec route without the spec option', res.status === 404);
  server.close();
}

// ── Plain http with basePath ──
{
  const handler = kagger({ spec: async () => document, basePath: '/api/docs' });
  const server = await listen(handler);
  let res = await fetch(`${server.url}/api/docs`);
  const html = await res.text();
  check('http: serves the page under basePath', res.status === 200 && html.includes('src="/api/docs/kagger.js"'));
  res = await fetch(`${server.url}/api/docs/openapi.json`);
  check('http: spec can be an async function', res.status === 200 && (await res.json()).openapi === '3.0.3');
  res = await fetch(`${server.url}/elsewhere`);
  check('http: paths outside basePath return 404', res.status === 404);
  res = await fetch(`${server.url}/api/docs`, { method: 'HEAD' });
  check('http: HEAD has no body', res.status === 200 && (await res.text()) === '');
  server.close();
}

// ── Fastify ──
{
  const app = Fastify();
  await app.register(kaggerFastify, { routePrefix: '/docs', spec: async () => document, title: 'Acme' });
  await app.register(async (scope) => scope.register(kaggerFastify, { routePrefix: 'reference', url: '/static/openapi.yaml', tryIt: false }), { prefix: '/v2' });
  app.get('/health', async () => 'ok');
  let res = await app.inject({ url: '/docs' });
  check('fastify: serves the page', res.statusCode === 200 && res.headers['content-type'].startsWith('text/html') && res.body.includes('"url":"/docs/openapi.json"') && res.body.includes('src="/docs/kagger.js"'));
  res = await app.inject({ url: '/docs/openapi.json' });
  check('fastify: serves a spec from an async function', res.statusCode === 200 && res.json().info.title === document.info.title);
  res = await app.inject({ url: '/docs/kagger.js' });
  check('fastify: serves kagger.js', res.statusCode === 200 && res.headers['content-type'].startsWith('text/javascript') && res.body.includes('Kagger'));
  res = await app.inject({ url: '/docs/kagger.css' });
  check('fastify: serves kagger.css', res.statusCode === 200 && res.headers['content-type'].startsWith('text/css'));
  res = await app.inject({ url: '/v2/reference' });
  check('fastify: respects the prefix it is registered under', res.statusCode === 200 && res.body.includes('src="/v2/reference/kagger.js"') && res.body.includes('"url":"/static/openapi.yaml"') && res.body.includes('"tryIt":false'));
  res = await app.inject({ url: '/v2/reference/openapi.json' });
  check('fastify: no spec route without the spec option', res.statusCode === 404);
  res = await app.inject({ url: '/health' });
  check('fastify: other routes are untouched', res.body === 'ok');
  let rejected = false;
  await Fastify().register(kaggerFastify, {}).ready().catch(() => (rejected = true));
  check('fastify: missing url and spec is rejected', rejected);
  await app.close();
}

// ── Module formats ──
check('CommonJS require works', typeof require('api-kagger/express').kagger === 'function');
check('renderHtml is exported', renderHtml({ options: { url: '/x' } }).includes("Kagger.mount('#kagger', {\"url\":\"/x\"})"));
let threw = false;
try {
  kagger({});
} catch {
  threw = true;
}
check('missing url and spec is rejected up front', threw);

process.exit(results.every(Boolean) ? 0 : 1);
