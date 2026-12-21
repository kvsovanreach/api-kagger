// Tests the Node adapters against real servers. Usage: `npm run build:lib && npm run test:adapters`.
import { createServer, get as httpGet } from 'node:http';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { createHmac, generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import { createRequire } from 'node:module';
import express from 'express';
import { launch } from './browser.mjs';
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
/** The options a page will mount with, read back from its data-kagger attribute. */
const optionsOf = (html) => {
  const found = /<div id="kagger" data-kagger="([^"]*)"><\/div>/.exec(html);
  return found ? JSON.parse(found[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')) : {};
};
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
  check('express: spec option points the page at <mount>/openapi.json', optionsOf(html).url === '/docs/openapi.json');
  check('express: an option that looks like markup stays a value', !html.includes('</script><b>') && optionsOf(html).title === 'Acme </script><b>');
  check('express: the page has no inline script, and links an icon', (html.match(/<script/g) ?? []).length === 1 && !html.includes('Kagger.mount') && html.includes('rel="icon" href="/docs/kagger.svg"'));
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
  // Strict Content-Security-Policy: fonts as files, an icon, and nothing inline.
  const strict = express();
  strict.use('/docs', kagger({ url: '/openapi.json', fonts: 'linked', favicon: '/static/icon.png' }));
  const strictServer = await listen(strict);
  const strictHtml = await (await fetch(`${strictServer.url}/docs`)).text();
  const linkedCss = await (await fetch(`${strictServer.url}/docs/kagger.linked.css`)).text();
  const fontRes = await fetch(`${strictServer.url}/docs/fonts/KhmerDigital-Regular.latin.woff2`);
  const fontBytes = Buffer.from(await fontRes.arrayBuffer());
  check('express: fonts: "linked" serves a stylesheet without data: fonts, and the font files', strictHtml.includes('href="/docs/kagger.linked.css"') && !linkedCss.includes('data:font') && linkedCss.includes("url('./fonts/KhmerDigital-Regular.khmer.woff2')") && fontRes.headers.get('content-type') === 'font/woff2' && fontBytes.subarray(0, 4).toString() === 'wOF2', `${fontRes.status} ${fontRes.headers.get('content-type')}`);
  check('express: font paths cannot wander', (await fetch(`${strictServer.url}/docs/fonts/..%2Fkagger.js`)).status === 404 && (await fetch(`${strictServer.url}/docs/fonts/OFL.txt`)).status === 404);
  check('express: favicon can be yours, and the mark is served by default', strictHtml.includes('rel="icon" href="/static/icon.png"') && (await fetch(`${server.url}/docs/kagger.svg`)).headers.get('content-type') === 'image/svg+xml');
  strictServer.close();
  // Framing: same origin only by default; an application's own policy is left alone.
  const framed = express();
  framed.use('/default', kagger({ url: '/openapi.json' }));
  framed.use('/portal', kagger({ url: '/openapi.json', allowFraming: 'https://portal.example.com' }));
  framed.use('/open', kagger({ url: '/openapi.json', allowFraming: true }));
  framed.use('/own', (_req, res, next) => (res.setHeader('Content-Security-Policy', "default-src 'self'"), next()), kagger({ url: '/openapi.json' }));
  const framedServer = await listen(framed);
  const frameHeaders = async (path) => { const h = (await fetch(`${framedServer.url}${path}`)).headers; return [h.get('content-security-policy'), h.get('x-frame-options')]; };
  check('express: only the same origin may frame the docs by default', JSON.stringify(await frameHeaders('/default')) === JSON.stringify(["frame-ancestors 'self'", 'SAMEORIGIN']));
  check('express: allowFraming names who else may, or lifts the restriction', JSON.stringify(await frameHeaders('/portal')) === JSON.stringify(["frame-ancestors 'self' https://portal.example.com", null]) && JSON.stringify(await frameHeaders('/open')) === JSON.stringify([null, null]));
  check('express: an application\'s own Content-Security-Policy is not replaced', (await frameHeaders('/own'))[0] === "default-src 'self'");
  framedServer.close();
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
  check('express: url option is passed through', optionsOf(html).url === '/static/openapi.yaml' && optionsOf(html).tryIt === false);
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
  check('fastify: serves the page', res.statusCode === 200 && res.headers['content-type'].startsWith('text/html') && optionsOf(res.body).url === '/docs/openapi.json' && res.body.includes('src="/docs/kagger.js"'));
  res = await app.inject({ url: '/docs/openapi.json' });
  check('fastify: serves a spec from an async function', res.statusCode === 200 && res.json().info.title === document.info.title);
  res = await app.inject({ url: '/docs/kagger.js' });
  check('fastify: serves kagger.js', res.statusCode === 200 && res.headers['content-type'].startsWith('text/javascript') && res.body.includes('Kagger'));
  res = await app.inject({ url: '/docs/kagger.css' });
  check('fastify: serves kagger.css', res.statusCode === 200 && res.headers['content-type'].startsWith('text/css'));
  res = await app.inject({ url: '/v2/reference' });
  check('fastify: respects the prefix it is registered under', res.statusCode === 200 && res.body.includes('src="/v2/reference/kagger.js"') && optionsOf(res.body).url === '/static/openapi.yaml' && optionsOf(res.body).tryIt === false);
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
// ── Token verification: the document is only served to a visitor with a valid token ──
{
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
  let keyRequests = 0;
  const idp = await listen((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/realms/acme/.well-known/openid-configuration') return res.end(JSON.stringify({ issuer: `${idp.url}/realms/acme`, jwks_uri: `${idp.url}/keys` }));
    if (req.url === '/keys') {
      keyRequests++;
      return res.end(JSON.stringify({ keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid: 'r1', use: 'sig', alg: 'RS256' }, { ...ec.publicKey.export({ format: 'jwk' }), kid: 'e1', use: 'sig' }] }));
    }
    res.statusCode = 404;
    res.end('{}');
  });
  const issuer = `${idp.url}/realms/acme`;
  const b64 = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const token = (claims = {}, { alg = 'RS256', kid = 'r1', key = rsa.privateKey, signature } = {}) => {
    const body = `${b64({ alg, kid, typ: 'JWT' })}.${b64({ iss: issuer, exp: now + 300, aud: 'api-docs', azp: 'docs-page', realm_access: { roles: ['support'] }, ...claims })}`;
    const made = signature ?? (alg === 'none' ? '' : alg.startsWith('HS') ? createHmac('sha256', key).update(body).digest('base64url') : cryptoSign('sha256', Buffer.from(body), alg.startsWith('ES') ? { key, dsaEncoding: 'ieee-p1363' } : key).toString('base64url'));
    return `${body}.${made}`;
  };
  const guarded = {
    openapi: '3.0.3', info: { title: 'Members', version: '1' },
    paths: {
      '/open': { get: { operationId: 'open', responses: { 200: { description: 'ok' } } } },
      '/refunds': { post: { operationId: 'refund', 'x-kagger-roles': ['support'], responses: { 200: { description: 'ok' } } } },
      '/purge': { delete: { operationId: 'purge', 'x-kagger-roles': ['admin'], responses: { 200: { description: 'ok' } } } },
    },
  };
  const app = express();
  app.use('/docs', kagger({ spec: guarded, login: { issuer, clientId: 'docs-page' }, verify: { audience: 'api-docs' } }));
  app.use('/default-audience', kagger({ spec: guarded, login: { issuer, clientId: 'docs-page' }, verify: true }));
  app.use('/any-audience', kagger({ spec: guarded, login: { issuer, clientId: 'docs-page' }, verify: { audience: null } }));
  app.use('/who', kagger({ spec: (req) => ({ ...guarded, info: { title: String(req.kagger.claims.sub), version: '1' } }), verify: { issuer }, audience: () => ({ roles: ['admin'] }) }));
  const server = await listen(app);
  const ask = (path, bearer) => fetch(`${server.url}${path}/openapi.json`, bearer === undefined ? {} : { headers: { authorization: `Bearer ${bearer}` } });

  let res = await ask('/docs');
  check('verify: no token is answered with 401 and a challenge', res.status === 401 && res.headers.get('www-authenticate').startsWith('Bearer error="invalid_token"') && (await res.json()).error === 'No token was sent.');
  check('verify: the page itself stays reachable, so visitors can sign in', (await fetch(`${server.url}/docs`)).status === 200);
  res = await ask('/docs', token());
  let served = await res.json();
  check('verify: a valid token gets the document, filtered by the roles in it', res.status === 200 && Object.keys(served.paths).join() === '/open,/refunds' && res.headers.get('cache-control') === 'private, no-store', JSON.stringify(Object.keys(served.paths ?? served)));
  res = await ask('/docs', token({}, { alg: 'ES256', kid: 'e1', key: ec.privateKey }));
  check('verify: elliptic-curve signatures are accepted', res.status === 200);
  res = await ask('/who', token({ sub: 'u_42', aud: 'something-else' }));
  served = await res.json();
  check('verify: the verified token is available to spec and audience', served.info.title === 'u_42' && Object.keys(served.paths).join() === '/open,/purge');

  // With `verify: true`, a token the same provider issued for another application is not enough.
  const foreign = token({ aud: 'billing', azp: 'billing-page' });
  check('verify: true accepts tokens issued for the page\'s own client', (await ask('/default-audience', token())).status === 200);
  check('verify: true refuses a token issued for another application', (await ask('/default-audience', foreign)).status === 403);
  check('verify: audience: null accepts any token from the issuer', (await ask('/any-audience', foreign)).status === 200);

  const refused = async (name, bearer, status, word) => {
    const response = await ask('/docs', bearer);
    const body = await response.json();
    check(`verify: ${name} is refused`, response.status === status && body.error.includes(word), `${response.status} ${body.error}`);
  };
  await refused('an expired token', token({ exp: now - 120 }), 401, 'expired');
  await refused('a token that is not valid yet', token({ nbf: now + 600 }), 401, 'not valid yet');
  await refused('a token from another issuer', token({ iss: 'https://evil.example/realms/acme' }), 401, 'different issuer');
  await refused('a token for another audience', token({ aud: 'billing', azp: 'billing-page' }), 403, 'different audience');
  await refused('a token signed by someone else', token({}, { key: stranger.privateKey }), 401, 'signature');
  const [head, , signature] = token().split('.');
  await refused('a token whose claims were changed', `${head}.${b64({ iss: issuer, exp: now + 300, aud: 'api-docs', realm_access: { roles: ['admin'] } })}.${signature}`, 401, 'signature');
  await refused('an unsigned token', token({}, { alg: 'none' }), 401, 'not accepted');
  await refused('a token signed with the public key as an HMAC secret', token({}, { alg: 'HS256', key: rsa.publicKey.export({ type: 'spki', format: 'pem' }) }), 401, 'not accepted');
  await refused('a token naming an unknown key', token({}, { kid: 'rotated-away' }), 401, 'does not list');
  await refused('something that is not a token', 'not.a.jwt', 401, 'well-formed');
  check('verify: each verifier fetches the provider\'s keys once and keeps them', keyRequests === 4, String(keyRequests));

  let why = '';
  try {
    kagger({ url: '/openapi.json', verify: { issuer } });
  } catch (err) {
    why = err.message;
  }
  check('verify: needs spec, and says so', why.includes('needs `spec`'));
  server.close();
  idp.close();
}

// ── A strict Content-Security-Policy, in a real browser ──
{
  const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'";
  const app = express();
  app.use((_req, res, next) => (res.setHeader('Content-Security-Policy', POLICY), next()));
  const spec = { openapi: '3.0.3', info: { title: 'ឯកសារ API', version: '1', description: 'Strict **policy** test.' }, paths: { '/ping': { get: { operationId: 'ping', summary: 'Ping', parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }], responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' } } } } } } } } } } };
  app.use('/docs', kagger({ spec, fonts: 'linked', accentColor: '#b4232c', radius: 0, locale: 'km', mock: true, defaultServer: 'mock' }));
  // The default stylesheet embeds its fonts, which this policy refuses: the page must still work.
  app.use('/embedded', kagger({ spec }));
  const server = await listen(app);
  const browser = await launch();
  const visit = async (path) => {
    const page = await browser.newPage();
    const problems = [];
    const fonts = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('response', (response) => response.url().includes('/fonts/') && fonts.push(response.url().split('/').pop()));
    await page.goto(`${server.url}${path}`);
    await page.waitForSelector('.intro h1');
    return { page, problems, fonts };
  };

  const strict = await visit('/docs');
  await strict.page.evaluate(() => document.fonts.ready);
  await strict.page.click('[data-testid="try-ping"]');
  await strict.page.click('[data-testid="send-ping"]');
  await strict.page.waitForSelector('[data-testid="live-ping"]');
  const state = await strict.page.evaluate(() => ({
    title: document.querySelector('.intro h1').textContent,
    accent: getComputedStyle(document.querySelector('.kagger')).getPropertyValue('--accent').trim(),
    khmer: document.fonts.check('600 16px "Khmer Digital"', 'ឯ'),
    khmerLink: document.querySelectorAll('[data-kagger-khmer]').length,
    status: document.querySelector('[data-testid="live-ping"] .status').textContent.trim(),
    version: window.Kagger.version,
  }));
  check('strict CSP: the page mounts from its attribute, with options applied', state.title === 'ឯកសារ API' && state.accent.includes('#b4232c') && /^\d/.test(state.version), JSON.stringify(state));
  check('strict CSP: nothing is refused by the policy', strict.problems.length === 0, strict.problems.join(' | ').slice(0, 300));
  check('strict CSP: the typeface comes from font files, Khmer included', strict.fonts.some((f) => f.includes('.latin.')) && strict.fonts.some((f) => f.includes('.khmer.')) && state.khmer && state.khmerLink === 0, strict.fonts.join(','));
  check('strict CSP: the console works', state.status.startsWith('200'), state.status);

  const embedded = await visit('/embedded');
  check('strict CSP: with the default stylesheet only the embedded fonts are refused', embedded.problems.length > 0 && embedded.problems.every((p) => /font/i.test(p)), embedded.problems.join(' | ').slice(0, 300));
  await browser.close();
  server.close();
}

check('renderHtml is exported', optionsOf(renderHtml({ options: { url: '/x' } })).url === '/x');
check('renderHtml can still mount with an inline script, for a spec inlined in a static page', renderHtml({ options: { url: '/x' }, inlineScript: true }).includes("Kagger.mount('#kagger', {\"url\":\"/x\"})"));
let threw = false;
try {
  kagger({});
} catch {
  threw = true;
}
check('missing url and spec is rejected up front', threw);

process.exit(results.every(Boolean) ? 0 : 1);
