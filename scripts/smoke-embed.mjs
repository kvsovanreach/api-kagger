// Checks the embeddable bundle (dist/lib) through examples/embed.html.
// Usage: `npm run build:lib`, then `npm run smoke:embed`.
import { readFileSync } from 'node:fs';
import { createHash, generateKeyPairSync, verify as cryptoVerify } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import { engine, isChrome, launch } from './browser.mjs';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await serve(root);
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
// The guarded-server checks deliberately call a host that does not exist.
// (each browser words that failure differently).
const expectedFailure = /ERR_NAME_NOT_RESOLVED|prod\.invalid|hostname could not be found|access control checks|plugin|status of 401 \(Unauthorized\)/;
page.on('pageerror', (e) => !expectedFailure.test(e.message) && errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !expectedFailure.test(m.text()) && errors.push(m.text()));

await page.goto(`${server.url}/examples/embed.html`);
await page.waitForSelector('.intro h1');
check('script tag exposes the Kagger global', await page.evaluate(() => typeof window.Kagger?.mount === 'function'));
check('mount() renders the spec', (await page.textContent('.intro h1')) === 'Trailhead API');
check('embeds do not show the spec health report by default', (await page.locator('[data-testid="lint-open"]').count()) === 0);
check('embeds hide "Open spec" by default', (await page.locator('.topbar >> text=Open spec').count()) === 0);
check('body margin is reset', (await page.evaluate(() => getComputedStyle(document.body).margin)) === '0px');

// update() swaps the document; unmount() cleans up.
await page.evaluate(() => {
  document.querySelector('#docs').remove();
  const el = document.createElement('div');
  el.id = 'docs2';
  document.body.append(el);
  window.instance = window.Kagger.mount('#docs2', {
    spec: { openapi: '3.0.3', info: { title: 'Inline', version: '1' }, paths: { '/ping': { get: { summary: 'Ping', responses: { 200: { description: 'ok' } } } } } },
    theme: 'dark',
  });
});
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Inline');
check('accepts an inline spec object', true);
check('theme option is applied', (await page.getAttribute('.kagger', 'data-theme')) === 'dark');
await page.evaluate(() => window.instance.update({ spec: 'openapi: 3.0.3\ninfo: {title: Updated, version: "2"}\npaths: {}' }));
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Updated');
check('update() loads a new spec', true);

// Custom logo: replacing the mark, co-branding beside it, and one image per theme.
const logo = (fill) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="60" height="24"><rect width="60" height="24" fill="${fill}"/></svg>`)}`;
const branded = { spec: { openapi: '3.0.3', info: { title: 'Logo test', version: '1' }, paths: {} } };
await page.evaluate((o) => window.instance.update({ ...o.branded, logo: o.logo }), { branded, logo: logo('#e11d48') });
await page.waitForSelector('.brand img.brand-logo');
check('logo option replaces the Kagger mark', (await page.locator('.brand svg').count()) === 0 && (await page.textContent('.brand')) === 'Kagger');
await page.evaluate((o) => window.instance.update({ ...o.branded, logoLayout: 'cobrand', theme: 'dark', logo: { light: o.light, dark: o.dark } }), { branded, light: logo('#111111'), dark: logo('#ffffff') });
await page.waitForSelector('.brand-times');
check('cobrand layout shows the Kagger mark and name × the custom logo', (await page.locator('.brand svg').count()) === 1 && (await page.textContent('.brand')).replace(/\s+/g, '') === 'Kagger×' && (await page.locator('.brand .brand-times + img').count()) === 1);
check('a per-theme logo follows the theme', decodeURIComponent(await page.getAttribute('.brand img', 'src')).includes('#ffffff'));
await page.screenshot({ path: '/tmp/kagger-shots/cobrand.png', clip: { x: 0, y: 0, width: 420, height: 52 } });

// Branding and behaviour options.
await page.evaluate(() =>
  window.instance.update({
    spec: { openapi: '3.0.3', info: { title: 'Branded', version: '1' }, servers: [{ url: 'https://a.example' }, { url: 'https://b.example' }], components: { securitySchemes: { key: { type: 'apiKey', in: 'header', name: 'X-Key' } } }, paths: { '/ping': { get: { summary: 'Ping', responses: { 200: { description: 'ok' } } } } } },
    title: 'Acme Docs',
    accentColor: '#e11d48',
    defaultServer: 'https://staging.example/v2/',
    tryIt: false,
  }),
);
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Branded');
check('title option replaces the brand name', (await page.textContent('.brand')) === 'Acme Docs');
{
  const set = await page.evaluate(() => ({ accent: getComputedStyle(document.querySelector('.kagger')).getPropertyValue('--accent').trim(), theme: document.querySelector('.kagger').dataset.theme }));
  check('accentColor option sets the accent', set.theme === 'dark' ? set.accent.includes('#e11d48') : set.accent === '#e11d48', JSON.stringify(set));
}
check('defaultServer adds and selects an unlisted URL', (await page.textContent('.code-body')).includes('https://staging.example/v2/ping'));
check('tryIt: false hides the console and Authorize', (await page.locator('.console, [data-testid="authorize"]').count()) === 0);

// Several specs with a switcher, and Markdown guide pages.
const mini = (title, version, path) => ({ openapi: '3.0.3', info: { title, version }, paths: { [path]: { get: { summary: `Get ${path}`, responses: { 200: { description: 'ok' } } } } } });
await page.evaluate((o) => window.instance.update({
  persist: false,
  specs: [{ name: 'Orders v1', spec: o.a }, { name: 'Orders v2', spec: o.b }],
  pages: [{ title: 'Getting started', content: 'Welcome.\n\n@try get-orders\n\n@try nope\n\n## Errors\n\n| Code | Meaning |\n| --- | --- |\n| `429` | Slow down, **please** |\n\n> Tokens expire after an hour.\n\n---\n\nDone.' }],
}), { a: mini('Orders', '1.0', '/orders'), b: mini('Orders', '2.0', '/v2/orders') });
await page.waitForSelector('#page-getting-started');
check('guide pages render before the endpoints, in the sidebar too', (await page.textContent('.sidebar .nav-group')).startsWith('Guides') && (await page.textContent('#page-getting-started h2')).startsWith('Getting started') && (await page.locator('#page-getting-started h3').textContent()) === 'Errors');
check('guide Markdown supports tables, quotes and rules', (await page.locator('#page-getting-started td').allTextContents()).join('|') === '429|Slow down, please' && (await page.locator('#page-getting-started blockquote').count()) === 1 && (await page.locator('#page-getting-started hr').count()) === 1);
check('a guide can embed a runnable endpoint', (await page.textContent('.try-card')).includes('Get /orders') && (await page.textContent('.try-missing')).includes('nope'));
await page.click('[data-testid="guide-try-get-orders"]');
await page.waitForSelector('[data-testid="send-get-orders"]');
check('its button opens that endpoint\'s console', (await page.evaluate(() => location.hash)) === '#op-get-orders');
await page.keyboard.press('ControlOrMeta+k');
await page.fill('.palette input', 'expire');
check('guide pages are searchable', (await page.textContent('.palette-item')).includes('Getting started') && (await page.textContent('.palette-context')).includes('Tokens expire'));
await page.keyboard.press('Escape');
check('the first API is shown first', (await page.textContent('#op-get-orders .op-path')) === '/orders' && (await page.textContent('[data-testid="api-switch"]')).trim() === 'Orders v1');
await page.click('[data-testid="api-switch"]');
await page.click('.select-menu [data-value="1"]');
await page.waitForSelector('#op-get-v2-orders');
check('the switcher loads another API and records it in the URL', (await page.textContent('.intro-eyebrow')).includes('v2.0') && new URL(page.url()).searchParams.get('api') === 'Orders v2');
await page.evaluate(() => history.replaceState(null, '', location.pathname));

// Language: a built-in locale, and messages that override or add strings.
const latinOnly = await page.evaluate(() => ({ link: document.querySelectorAll('[data-kagger-khmer]').length, latin: document.fonts.check('400 16px "Khmer Digital"', 'Search') }));
check('a page without Khmer text does not fetch the Khmer glyphs', latinOnly.link === 0 && latinOnly.latin, JSON.stringify(latinOnly));
await page.evaluate(() => window.instance.update({ persist: false, locale: 'km', messages: { Search: 'ស្វែង' }, spec: { openapi: '3.0.3', info: { title: 'ភាសា', version: '1' }, paths: { '/ping': { get: { summary: 'Ping', responses: { 200: { description: 'ok' } } } } } } }));
await page.waitForFunction(() => document.querySelector('.search-trigger span')?.textContent === 'ស្វែង');
const khmerFont = await page.evaluate(async () => {
  await new Promise((done) => {
    const link = document.querySelector('[data-kagger-khmer]');
    if (!link || link.sheet) done();
    else link.addEventListener('load', done), link.addEventListener('error', done);
  });
  const faces = await document.fonts.load('400 16px "Khmer Digital"', 'ក');
  return { href: document.querySelector('[data-kagger-khmer]')?.getAttribute('href') ?? '', faces: faces.length, links: document.querySelectorAll('[data-kagger-khmer]').length };
});
check('Khmer text fetches the Khmer glyphs, once, from beside kagger.css', khmerFont.href.endsWith('/dist/lib/kagger-khmer.css') && khmerFont.faces === 1 && khmerFont.links === 1, JSON.stringify(khmerFont));
check('locale and messages translate the interface', (await page.textContent('.nav-intro')).trim() === 'សេចក្តីផ្តើម' && (await page.getAttribute('.kagger', 'lang')) === 'km');
await page.evaluate(() => window.instance.update({ persist: false, locale: 'km', feedback: () => {}, spec: { openapi: '3.0.3', info: { title: 'ភាសា', version: '1' }, paths: { '/ping': { get: { operationId: 'ping', summary: 'Ping', responses: { 200: { description: 'ok' } } } } } } }));
await page.waitForSelector('[data-testid="feedback-ping"]');
check('the feedback question is translated too', (await page.textContent('[data-testid="feedback-ping"]')).includes('តើព័ត៌មាននេះមានប្រយោជន៍ទេ?'));
await page.evaluate(() => window.instance.update({ persist: false, locale: 'km', feedback: undefined, spec: { openapi: '3.0.3', info: { title: 'ភាសា', version: '1' }, paths: { '/ping': { get: { summary: 'Ping', responses: { 200: { description: 'ok' } } } } } } }));
await page.waitForFunction(() => !document.querySelector('[data-testid="feedback-ping"]'));
await page.evaluate(() => window.instance.update({ persist: false, locale: 'fr', messages: { 'Try it': 'Essayer' }, spec: { openapi: '3.0.3', info: { title: 'Langue', version: '1' }, paths: { '/ping': { get: { summary: 'Ping', responses: { 200: { description: 'ok' } } } } } } }));
await page.waitForFunction(() => document.querySelector('[data-testid="try-get-ping"]')?.textContent.trim() === 'Essayer');
check('a custom locale falls back to English for untranslated text', (await page.textContent('.nav-intro')).trim() === 'Introduction');
await page.evaluate(() => window.instance.update({ persist: false, spec: { openapi: '3.0.3', info: { title: 'Back', version: '1' }, paths: {} } }));
await page.waitForFunction(() => document.querySelector('.search-trigger span')?.textContent === 'Search');

// The in-browser mock answers from the spec without touching the network.
let networkCalls = 0;
const countCalls = (r) => r.url().includes('kagger-mock') && networkCalls++;
page.on('request', countCalls);
await page.evaluate(() => window.instance.update({ persist: false, mock: true, defaultServer: 'mock', languageSwitcher: true, spec: { openapi: '3.0.3', info: { title: 'Offline', version: '1' }, servers: [{ url: 'https://real.invalid' }], paths: { '/pets/{id}': { get: { summary: 'Get a pet', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' }, example: 'p1' }], responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'object', properties: { id: { type: 'string', example: 'p1' }, name: { type: 'string', example: 'Rex' } } } } } }, 404: { description: 'no' } } } } } } }));
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Offline');
check('defaultServer: "mock" selects the in-browser mock', (await page.textContent('[data-testid="environment"]')).includes('Mock'));
await page.click('[data-testid="try-get-pets-id"]');
await page.click('[data-testid="send-get-pets-id"]');
await page.waitForSelector('[data-testid="live-get-pets-id"]');
check('the mock answers from the spec with no network request', (await page.textContent('[data-testid="live-get-pets-id"] .status')).startsWith('200') && (await page.textContent('#op-get-pets-id .code-card:last-child .code-body')).includes('"name": "Rex"') && networkCalls === 0 && (await page.textContent('#op-get-pets-id .validation')).includes('Matches'));
page.off('request', countCalls);
await page.click('[data-testid="language"]');
await page.click('.select-menu [data-value="km"]');
check('visitors can switch the language', (await page.textContent('.nav-intro')).trim() === 'សេចក្តីផ្តើម');
await page.click('[data-testid="language"]');
await page.click('.select-menu [data-value="en"]');

// AWS Signature V4 and the onRequest hook both act on the request just before it is sent.
const seen = [];
await page.route('https://abc.execute-api.eu-west-1.amazonaws.com/**', (route) => {
  seen.push(route.request().headers());
  route.fulfill({ json: { ok: true }, headers: { 'Access-Control-Allow-Origin': '*' } });
});
await page.evaluate(() => window.instance.update({
  persist: false,
  onRequest: (request) => ({ ...request, headers: { ...request.headers, 'X-Request-Id': 'from-hook' } }),
  spec: { openapi: '3.0.3', info: { title: 'Signed', version: '1' }, servers: [{ url: 'https://abc.execute-api.eu-west-1.amazonaws.com/prod' }], security: [{ iam: [] }], components: { securitySchemes: { iam: { type: 'apiKey', name: 'Authorization', in: 'header', 'x-amazon-apigateway-authtype': 'awsSigv4' } } }, paths: { '/orders': { get: { summary: 'Orders', responses: { 200: { description: 'ok' } } } } } },
}));
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Signed');
check('a SigV4 scheme shows the shape of the signature in code samples', (await page.textContent('.code-body')).includes('AWS4-HMAC-SHA256 Credential=<access-key>'));
await page.click('[data-testid="authorize"]');
check('the Authorize dialog asks for AWS keys', (await page.textContent('.auth-field label')).includes('AWS Signature V4') && (await page.getAttribute('#auth-iam', 'placeholder')).startsWith('accessKeyId:secretAccessKey'));
await page.fill('#auth-iam', 'AKIDEXAMPLE:wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY');
await page.click('.dialog button[type="submit"]');
await page.click('[data-testid="try-get-orders"]');
await page.click('[data-testid="send-get-orders"]');
await page.waitForSelector('[data-testid="live-get-orders"]');
check('requests are signed with AWS Signature V4 for the host\'s region and service', /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/eu-west-1\/execute-api\/aws4_request, SignedHeaders=host;x-amz-date, Signature=[0-9a-f]{64}$/.test(seen[0]?.authorization ?? '') && /^\d{8}T\d{6}Z$/.test(seen[0]?.['x-amz-date'] ?? ''), seen[0]?.authorization);
check('the onRequest hook can add to the request', seen[0]?.['x-request-id'] === 'from-hook');

// Feedback, edit links, events, role filtering and theming.
const events = [];
await page.exposeFunction('recordEvent', (name, detail) => events.push({ name, ...detail }));
let feedbackBody = null;
await page.route('**/feedback-endpoint', (route) => {
  feedbackBody = JSON.parse(route.request().postData());
  route.fulfill({ status: 204, body: '' });
});
await page.evaluate(() => window.instance.update({
  persist: false,
  mock: true,
  defaultServer: 'mock',
  feedback: '/feedback-endpoint',
  editUrl: 'https://github.com/acme/api/search?q={operationId}&path={path}',
  onEvent: (name, detail) => window.recordEvent(name, detail),
  roles: ['support'],
  font: 'Georgia, serif',
  radius: 0,
  density: 'compact',
  links: [{ label: 'Status', href: 'https://status.acme.example' }],
  footer: 'Questions? Write to **support**.',
  spec: { openapi: '3.0.3', info: { title: 'Team API', version: '3' }, paths: {
    '/tickets': { get: { operationId: 'listTickets', summary: 'List tickets', responses: { 200: { description: 'ok' } } } },
    '/refunds': { post: { operationId: 'refund', summary: 'Refund', 'x-kagger-roles': ['support', 'admin'], 'x-kagger-try-it': false, responses: { 200: { description: 'ok' } } } },
    '/users': { delete: { operationId: 'purge', summary: 'Purge', 'x-kagger-roles': ['admin'], responses: { 204: { description: 'ok' } } } },
    '/debug': { get: { operationId: 'debug', summary: 'Debug', 'x-internal': true, responses: { 200: { description: 'ok' } } } },
  } },
}));
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Team API');
check('endpoints are shown by role, and internal ones are hidden', (await page.locator('.op-title').allTextContents()).map((t) => t.trim()).join(',') === 'List tickets,Refund');
check('x-kagger-try-it: false removes the console for that endpoint', (await page.locator('#op-refund .console').count()) === 0 && (await page.locator('#op-listtickets .console').count()) === 1);
const look = await page.evaluate(() => ({ font: getComputedStyle(document.querySelector('.intro h1')).fontFamily, radius: getComputedStyle(document.querySelector('.code-card')).borderRadius, compact: document.querySelector('.kagger').classList.contains('density-compact'), link: document.querySelector('.topbar-link')?.textContent, footer: document.querySelector('.page-footer')?.textContent }));
check('font, radius, density, links and footer options apply', look.font.startsWith('Georgia') && look.radius === '0px' && look.compact && look.link === 'Status' && look.footer.includes('Write to support.'), JSON.stringify(look));
check('edit links are built from the template', (await page.getAttribute('#op-listtickets .edit-link', 'href')) === 'https://github.com/acme/api/search?q=listTickets&path=%2Ftickets');
await page.locator('[data-testid="feedback-listtickets"] button[data-answer="no"]').click();
await page.fill('#feedback-listtickets', 'The pagination is not explained.');
await page.locator('[data-testid="feedback-listtickets"] button[type="submit"]').click();
await page.waitForFunction(() => document.querySelector('[data-testid="feedback-listtickets"]')?.textContent.includes('Thanks'));
check('feedback is posted with the endpoint and the comment', feedbackBody?.helpful === false && feedbackBody.operationId === 'listTickets' && feedbackBody.comment === 'The pagination is not explained.' && feedbackBody.api === 'Team API' && feedbackBody.version === '3');
await page.click('[data-testid="try-listtickets"]');
await page.click('[data-testid="send-listtickets"]');
await page.waitForSelector('[data-testid="live-listtickets"]');
const eventNames = events.map((e) => e.name);
const requestEvent = events.find((e) => e.name === 'request');
check('events are reported without bodies or credentials', ['spec-loaded', 'feedback', 'console-open', 'request'].every((n) => eventNames.includes(n)) && requestEvent.operationId === 'listTickets' && requestEvent.status === 200 && requestEvent.mock === true && !JSON.stringify(events).includes('pagination'), eventNames.join(','));
// Sidebar labels, the derived dark accent, and events for theme and language.
await page.evaluate(() => window.instance.update({
  persist: false, theme: 'dark', accentColor: '#1b2559', navLabels: 'both', languageSwitcher: true,
  onEvent: (name, detail) => window.recordEvent(name, detail),
  spec: { openapi: '3.0.3', info: { title: 'Generated', version: '1' }, paths: {
    '/users/me': { get: { operationId: 'me', summary: 'Me', responses: { 200: { description: 'ok' } } } },
    '/documents/{id}': { put: { operationId: 'put', responses: { 200: { description: 'ok' } } } },
  } },
}));
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Generated');
const nav = await page.evaluate(() => [...document.querySelectorAll('.sidebar .nav-link:not(.nav-intro)')].map((a) => [...a.querySelectorAll('.nav-two > *, .nav-label-path')].map((e) => e.textContent).join(' | ')));
check('navLabels: "both" shows the path under the summary, and the path alone when there is no summary', nav.join(' ; ') === 'Me | /users/me ; /documents/{id}', nav.join(' ; '));
const darkAccent = await page.evaluate(() => {
  const probe = document.createElement('span');
  probe.style.color = 'var(--accent)';
  document.querySelector('.kagger').appendChild(probe);
  const [r, g, b] = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number);
  probe.remove();
  // Works for rgb() and for the 0-1 channels of color(srgb …) and oklab-derived values.
  return { declared: getComputedStyle(document.querySelector('.kagger')).getPropertyValue('--accent').trim(), light: getComputedStyle(probe).color, r, g, b };
});
check('one accent colour is lightened for the dark theme', darkAccent.declared.startsWith('color-mix(') && darkAccent.declared.includes('#1b2559'), JSON.stringify(darkAccent));
await page.evaluate(() => window.instance.update({ persist: false, navLabels: 'path', languageSwitcher: true, onEvent: (name, detail) => window.recordEvent(name, detail), spec: { openapi: '3.0.3', info: { title: 'Generated', version: '1' }, paths: { '/users/me': { get: { operationId: 'me', summary: 'Me', responses: { 200: { description: 'ok' } } } } } } }));
await page.waitForFunction(() => document.querySelector('.sidebar .nav-label-path')?.textContent === '/users/me');
check('navLabels: "path" labels endpoints by path', true);
await page.click('button[aria-label^="Switch to"]');
await page.waitForFunction(() => true);
check('changing the theme is reported', events.some((e) => e.name === 'theme' && ['light', 'dark'].includes(e.theme)), JSON.stringify(events.slice(-2)));
{
  const packaged = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  const shown = await page.evaluate(() => ({ api: window.Kagger.version, sidebar: document.querySelector('[data-testid="kagger-version"] span')?.textContent, root: document.querySelector('.kagger').dataset.kaggerVersion }));
  check('the page shows the version of the package it was built from', shown.api === packaged && shown.sidebar === packaged && shown.root === packaged, JSON.stringify({ packaged, ...shown }));
  await page.evaluate(() => window.instance.update({ persist: false, showVersion: false, spec: { openapi: '3.0.3', info: { title: 'Generated', version: '1' }, paths: {} } }));
  await page.waitForFunction(() => !document.querySelector('[data-testid="kagger-version"]'));
  check('showVersion: false hides it from the page but not from scripts', (await page.evaluate(() => document.querySelector('.kagger').dataset.kaggerVersion)) === packaged);
}

// Specs behind the host application's own sign-in.
{
  const seen = [];
  await page.route('**/private/**', (route) => {
    const request = route.request();
    seen.push({ path: new URL(request.url()).pathname, token: request.headers()['x-csrf'] ?? null });
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/denied')) return route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"login required"}' });
    const doc = { openapi: '3.0.3', info: { title: 'Private API', version: '1' }, paths: { '/a': { get: { operationId: 'a', summary: 'A', responses: { 200: { description: 'ok', content: { 'application/json': { schema: { $ref: './parts.json#/Thing' } } } } } } } } };
    if (path.endsWith('/parts.json')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ Thing: { type: 'object' } }) });
    if (path.endsWith('/wrapped')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, data: { spec: doc } }) });
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(doc) });
  });
  await page.evaluate(() => window.instance.update({ persist: false, url: '/private/openapi.json', request: { credentials: 'include', headers: { 'X-CSRF': 't0ken' } } }));
  await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Private API');
  check('request options go with the spec and the files it references', seen.length === 2 && seen.every((r) => r.token === 't0ken') && seen[1].path.endsWith('/parts.json'), JSON.stringify(seen));
  await page.evaluate(() => window.instance.update({ persist: false, url: '/private/wrapped', loadSpec: async (url) => (await (await fetch(url)).json()).data.spec, title: 'Wrapped' }));
  await page.waitForFunction(() => document.querySelector('.brand')?.textContent.includes('Wrapped') && document.querySelector('.intro h1')?.textContent === 'Private API');
  check('loadSpec can unwrap a spec from another response', seen.some((r) => r.path.endsWith('/wrapped')));
  await page.evaluate(() => {
    window.loadErrors = [];
    window.instance.update({ persist: false, url: '/private/denied', onError: (error) => (window.loadErrors.push(error), error.status === 401 ? 'Your session has ended. Sign in to the dashboard again.' : undefined) });
  });
  await page.waitForSelector('.state-error');
  const failure = await page.evaluate(() => ({ shown: document.querySelector('.state-error p').textContent, errors: window.loadErrors }));
  check('onError hears the status and can reword the message', failure.errors.length === 1 && failure.errors[0].status === 401 && failure.errors[0].url.endsWith('/private/denied') && failure.shown === 'Your session has ended. Sign in to the dashboard again.', JSON.stringify(failure));
  await page.unroute('**/private/**');
}

// Plugins: content under an endpoint, a response viewer of your own, and a change to each request.
await page.evaluate(() => {
  window.pluginLog = { requests: [], cleaned: 0 };
  window.instance.update({
    persist: false, mock: true, defaultServer: 'mock',
    plugins: [
      { name: 'rate-limits', operation: (op, el) => { if (op.extensions['x-rate-limit']) el.textContent = `Limit: ${op.extensions['x-rate-limit']} (${op.method} ${op.path})`; } },
      {
        name: 'csv-table',
        response: {
          match: (res) => res.contentType.startsWith('text/csv'),
          render: (res, el) => {
            const table = document.createElement('table');
            for (const line of res.body.trim().split('\n')) {
              const row = table.insertRow();
              for (const cell of line.split(',')) row.insertCell().textContent = cell;
            }
            el.append(table);
            return () => window.pluginLog.cleaned++;
          },
        },
        request: (request) => (window.pluginLog.requests.push(request.url), { ...request, headers: { ...request.headers, 'X-Plugin': 'yes' } }),
      },
      { name: 'broken', operation: () => { throw new Error('plugin bug'); } },
      'not a plugin',
    ],
    spec: { openapi: '3.0.3', info: { title: 'Plugged', version: '1' }, paths: {
      '/report': { get: { operationId: 'report', summary: 'Report', 'x-rate-limit': '60/min', responses: { 200: { description: 'ok', content: { 'text/csv': { example: 'name,total\nPine,3\nOak,5' } } } } } },
      '/plain': { get: { operationId: 'plain', summary: 'Plain', responses: { 200: { description: 'ok', content: { 'application/json': { example: { ok: true } } } } } } },
    } },
  });
});
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Plugged');
const plugged = await page.evaluate(() => ({ report: document.querySelector('#op-report .plugin-rate-limits')?.textContent, plain: getComputedStyle(document.querySelector('#op-plain .plugin-rate-limits')).display, failed: document.querySelectorAll('.plugin-failed').length, titles: document.querySelectorAll('.op-title').length }));
check('plugins: an operation hook adds content from a vendor extension, and nothing where there is none', plugged.report === 'Limit: 60/min (get /report)' && plugged.plain === 'none', JSON.stringify(plugged));
check('plugins: one that throws does not disturb the page', plugged.failed === 0 && plugged.titles === 2, JSON.stringify(plugged));
await page.click('[data-testid="try-report"]');
await page.click('[data-testid="send-report"]');
await page.waitForSelector('#op-report .plugin-csv-table table');
const csv = await page.evaluate(() => ({ cells: [...document.querySelectorAll('#op-report .plugin-csv-table td')].map((td) => td.textContent).join('|'), status: document.querySelector('[data-testid="live-report"] .status').textContent.trim(), requests: window.pluginLog.requests.length }));
check('plugins: a response viewer replaces the default body for what it matches', csv.cells === 'name|total|Pine|3|Oak|5' && csv.status.startsWith('200'), JSON.stringify(csv));
check('plugins: a request hook sees each request', csv.requests === 1);
await page.click('[data-testid="try-plain"]');
await page.click('[data-testid="send-plain"]');
await page.waitForSelector('[data-testid="live-plain"]');
check('plugins: other responses keep the default view', (await page.locator('#op-plain .plugin-csv-table').count()) === 0 && (await page.textContent('#op-plain .op-aside')).includes('"ok": true'));
await page.evaluate(() => window.instance.update({ persist: false, spec: { openapi: '3.0.3', info: { title: 'Unplugged', version: '1' }, paths: {} } }));
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Unplugged');
check('plugins: what a hook returned is called when its element goes away', (await page.evaluate(() => window.pluginLog.cleaned)) >= 1);

// Key-pair credentials: every request signed (RFC 9421), or a key-bound token with a proof (DPoP).
{
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
  const seen = [];
  const nonces = new Set();
  const verifyJwt = (token) => {
    const [head, body, signature] = token.split('.');
    return cryptoVerify('sha256', Buffer.from(`${head}.${body}`), { key: pair.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')) ? JSON.parse(Buffer.from(body, 'base64url').toString()) : null;
  };
  // A stand-in for an API that accepts only key-pair clients, checking what a real one checks.
  const api = createHttpServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const cors = { 'Access-Control-Allow-Origin': req.headers.origin ?? '*', 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Expose-Headers': 'WWW-Authenticate' };
      const answer = (status, value) => res.writeHead(status, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(value));
      if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
      const url = `http://127.0.0.1:${api.address().port}${req.url}`;
      if (req.url === '/v1/oauth/token') {
        const form = new URLSearchParams(body.toString());
        const claims = verifyJwt(form.get('client_assertion') ?? '..');
        seen.push({ kind: 'token', ok: Boolean(claims), claims });
        return claims && claims.iss === 'occ_kagger' && claims.aud === url ? answer(200, { access_token: 'oca_bound', token_type: 'DPoP', expires_in: 600 }) : answer(401, { error: 'invalid_client' });
      }
      const input = req.headers['signature-input'];
      if (input) {
        const params = input.slice(input.indexOf('=') + 1);
        const covered = [...params.slice(1, params.indexOf(')')).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
        const lines = covered.map((name) => `"${name}": ${name === '@method' ? req.method : name === '@target-uri' ? url : req.headers[name]}`);
        lines.push(`"@signature-params": ${params}`);
        const signature = Buffer.from(/=:(.*):$/.exec(req.headers.signature)[1], 'base64');
        const nonce = /nonce="([^"]+)"/.exec(params)[1];
        const digestOk = !body.length || req.headers['content-digest'] === `sha-256=:${createHash('sha256').update(body).digest('base64')}:`;
        const ok = cryptoVerify('sha256', Buffer.from(lines.join('\n')), { key: pair.publicKey, dsaEncoding: 'ieee-p1363' }, signature) && digestOk && !nonces.has(nonce) && /keyid="occ_kagger"/.test(params) && (!body.length || covered.includes('content-digest'));
        nonces.add(nonce);
        seen.push({ kind: 'signature', method: req.method, path: req.url, ok, covered, type: req.headers['content-type'], bytes: body.length, hasFile: body.includes('PNGDATA') });
        return ok ? answer(200, { signed: true }) : answer(401, { error: 'bad signature' });
      }
      if ((req.headers.authorization ?? '').startsWith('DPoP ')) {
        const proof = verifyJwt(req.headers.dpop ?? '..');
        const ok = Boolean(proof) && req.headers.authorization === 'DPoP oca_bound' && proof.htm === req.method && proof.htu === url.split('?')[0] && proof.ath === createHash('sha256').update('oca_bound').digest('base64url') && (!body.length || proof.bsh === createHash('sha256').update(body).digest('base64url'));
        seen.push({ kind: 'dpop', method: req.method, path: req.url, ok });
        return ok ? answer(200, { proved: true }) : answer(401, { error: 'bad proof' });
      }
      seen.push({ kind: 'none', path: req.url, authorization: req.headers.authorization ?? null, signatureHeader: req.headers.signature ?? null });
      answer(401, { error: 'no credential' });
    });
  });
  await new Promise((done) => api.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${api.address().port}`;
  await page.evaluate((server) => {
    const ok = { 200: { description: 'ok' }, 401: { description: 'no' } };
    window.instance.update({
    persist: false,
    spec: { openapi: '3.0.3', info: { title: 'Signed API', version: '1' }, servers: [{ url: server }], security: [{ Signature: [] }, { Token: [] }], paths: {
      '/v1/jobs': {
        get: { operationId: 'listJobs', summary: 'List', parameters: [{ name: 'status', in: 'query', schema: { type: 'string' }, example: 'done' }], responses: ok },
        post: { operationId: 'createJob', summary: 'Create', requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string', example: 'ឯកសារ' } } } } } }, responses: ok },
      },
      '/v1/ocr': { post: { operationId: 'ocr', summary: 'Read a page', requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { single_line: { type: 'string', example: 'true' }, file: { type: 'string', format: 'binary' } } } } } }, responses: ok } },
      '/v1/oauth/token': { post: { operationId: 'token', summary: 'Token', security: [], responses: ok } },
    }, components: { securitySchemes: {
      Signature: { type: 'apiKey', in: 'header', name: 'Signature', description: 'HTTP Message Signatures.' },
      Token: { type: 'http', scheme: 'DPoP' },
    } } },
    });
  }, origin);
  await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Signed API');
  const send = async (id) => {
    if (!(await page.locator(`[data-testid="send-${id}"]`).count())) await page.click(`[data-testid="try-${id}"]`);
    const before = seen.length;
    await page.click(`[data-testid="send-${id}"]`);
    // Wait for the API itself to have answered this request (a token request may come first).
    for (let i = 0; i < 100 && !(seen.length > before && seen.at(-1).kind !== 'token'); i++) await page.waitForTimeout(50);
    await page.waitForTimeout(250);
    return (await page.textContent(`[data-testid="live-${id}"] .status`)).trim();
  };

  // Way 1: sign each request.
  await page.click('[data-testid="authorize"]');
  check('key pair: both schemes are recognised from the spec', (await page.locator('[data-testid="key-Signature"]').count()) === 1 && (await page.locator('[data-testid="key-Token"]').count()) === 1 && (await page.getAttribute('#auth-Signature', 'type')) === 'text');
  await page.fill('[data-testid="key-Signature"]', pair.publicKey.export({ type: 'spki', format: 'pem' }));
  await page.click('[data-testid="key-use-Signature"]');
  await page.waitForSelector('.key-field .form-error');
  check('key pair: a public key is refused with a reason', (await page.textContent('.key-field .form-error')).includes('public key'));
  await page.fill('#auth-Signature', 'occ_kagger');
  await page.fill('[data-testid="key-Signature"]', pem);
  await page.click('[data-testid="key-use-Signature"]');
  await page.waitForSelector('[data-testid="key-loaded-Signature"]');
  check('key pair: a private key is read and named', (await page.textContent('[data-testid="key-loaded-Signature"]')).includes('EC P-256') && (await page.locator('[data-testid="key-Signature"]').count()) === 0);
  await page.locator('[role="dialog"] button[type="submit"]').last().click();
  await page.waitForSelector('[role="dialog"]', { state: 'detached' });
  const stored = await page.evaluate(() => JSON.stringify(Object.entries(sessionStorage)) + JSON.stringify(Object.entries(localStorage)));
  check('key pair: the private key is not written to storage', !stored.includes('PRIVATE KEY') && !stored.includes(pem.split('\n')[1]));

  check('key pair: a signed GET is accepted, query included', (await send('listjobs')).startsWith('200') && seen.at(-1).ok && seen.at(-1).path === '/v1/jobs?status=done' && seen.at(-1).covered.join() === '@method,@target-uri', JSON.stringify(seen.at(-1)));
  check('key pair: a signed JSON body is accepted with its digest', (await send('createjob')).startsWith('200') && seen.at(-1).ok && seen.at(-1).covered.join() === '@method,@target-uri,content-type,content-digest', JSON.stringify(seen.at(-1)));
  check('key pair: sending again signs again, with a new nonce', (await send('createjob')).startsWith('200') && seen.at(-1).ok);
  await page.click('[data-testid="try-ocr"]');
  await page.locator('#op-ocr input[type="file"]').setInputFiles({ name: 'page.png', mimeType: 'image/png', buffer: Buffer.from('PNGDATA\u0000\u00ff binary') });
  check('key pair: a signed multipart upload is accepted, file included', (await send('ocr')).startsWith('200') && seen.at(-1).ok && seen.at(-1).type.startsWith('multipart/form-data; boundary=----kagger') && seen.at(-1).hasFile, JSON.stringify(seen.at(-1)));
  const sample = await page.textContent('#op-listjobs .code-card pre');
  check('key pair: code samples show the shape of the headers, not the client id as a key', sample.includes('Signature-Input') && !sample.includes('occ_kagger'), sample.slice(0, 300));

  // Way 2: a token bound to the key, with a proof on every request.
  await page.click('[data-testid="authorize"]');
  await page.fill('#auth-Signature', '');
  await page.fill('#auth-Token', 'occ_kagger');
  await page.waitForSelector('[data-testid="key-loaded-Token"]');
  check('key pair: the key follows its client id to the other scheme', true);
  await page.locator('[role="dialog"] button[type="submit"]').last().click();
  await page.waitForSelector('[role="dialog"]', { state: 'detached' });
  const tokensBefore = seen.filter((r) => r.kind === 'token').length;
  check('key pair: a token is asked for with a signed statement, then sent with a proof', (await send('listjobs')).startsWith('200') && seen.at(-1).kind === 'dpop' && seen.at(-1).ok && seen.filter((r) => r.kind === 'token').length === tokensBefore + 1 && seen.find((r) => r.kind === 'token').ok, JSON.stringify(seen.slice(-2)));
  check('key pair: the token is kept, and each request gets a new proof covering its body', (await send('createjob')).startsWith('200') && seen.at(-1).ok && seen.filter((r) => r.kind === 'token').length === tokensBefore + 1, JSON.stringify(seen.at(-1)));

  check('key pair: nothing was ever sent without a proof', seen.filter((r) => r.kind === 'none').length === 0, JSON.stringify(seen.filter((r) => r.kind === 'none')));
  api.close();
}

// Script URLs in options never become links or images.
await page.evaluate(() => window.instance.update({
  persist: false,
  logo: 'javascript:alert(1)',
  editUrl: 'javascript:alert("{operationId}")',
  links: [{ label: 'Bad', href: 'javascript:alert(1)' }, { label: 'Mail', href: 'mailto:api@acme.example' }],
  spec: { openapi: '3.0.3', info: { title: 'Guarded', version: '1' }, paths: { '/a': { get: { operationId: 'a', summary: 'A', responses: { 200: { description: 'ok' } } } } } },
}));
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Guarded');
const guarded = await page.evaluate(() => ({ links: [...document.querySelectorAll('.topbar-link')].map((a) => a.getAttribute('href')), edit: document.querySelectorAll('.edit-link').length, logo: document.querySelectorAll('.brand-logo').length, scripts: [...document.querySelectorAll('a[href^="javascript:" i], img[src^="javascript:" i]')].length }));
check('script URLs in options are dropped', guarded.links.join() === 'mailto:api@acme.example' && guarded.edit === 0 && guarded.logo === 0 && guarded.scripts === 0, JSON.stringify(guarded));
await page.evaluate(() => window.instance.update({ persist: false, spec: { openapi: '3.0.3', info: { title: 'Plain', version: '1' }, paths: {} } }));
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Plain');

// AsyncAPI over WebSocket: connect to a channel, send a message, see what comes back.
{
  const frame = (text) => {
    const data = Buffer.from(text);
    return Buffer.concat([data.length < 126 ? Buffer.from([0x81, data.length]) : Buffer.from([0x81, 126, data.length >> 8, data.length & 255]), data]);
  };
  const paths = [];
  const wsServer = createHttpServer().on('upgrade', (request, socket) => {
    paths.push(request.url);
    const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.write(frame(JSON.stringify({ type: 'welcome', room: request.url })));
    socket.on('data', (buffer) => {
      const opcode = buffer[0] & 0x0f;
      if (opcode === 8) return socket.end(Buffer.from([0x88, 0x02, 0x03, 0xe8]));
      if (opcode !== 1) return;
      let length = buffer[1] & 0x7f;
      let at = 2;
      if (length === 126) {
        length = buffer.readUInt16BE(2);
        at = 4;
      }
      const mask = buffer.subarray(at, at + 4);
      const text = Buffer.from(buffer.subarray(at + 4, at + 4 + length).map((byte, i) => byte ^ mask[i % 4])).toString();
      socket.write(frame(JSON.stringify({ type: 'echo', got: JSON.parse(text) })));
    });
    socket.on('error', () => {});
  });
  await new Promise((done) => wsServer.listen(0, '127.0.0.1', done));
  const wsPort = wsServer.address().port;
  await page.evaluate((port) => window.instance.update({
    persist: false,
    spec: {
      asyncapi: '2.6.0', info: { title: 'Chat', version: '1' },
      servers: { live: { url: `127.0.0.1:${port}`, protocol: 'ws' } },
      channels: { 'rooms/{roomId}': {
        publish: { operationId: 'say', summary: 'Say something', message: { payload: { type: 'object', properties: { text: { type: 'string', example: 'hello' } } } } },
        subscribe: { operationId: 'listen', summary: 'Hear the room', message: { payload: { type: 'object', properties: { type: { type: 'string' } } } } },
      } },
    },
  }), wsPort);
  await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Chat');
  check('WebSocket channels get a console', (await page.locator('.channel-console').count()) === 2);
  await page.click('[data-testid="try-say"]');
  await page.click('[data-testid="ws-connect-say"]');
  check('a missing channel parameter is asked for before connecting', (await page.textContent('[data-testid="ws-log-say"]')).includes('Fill in roomId first.') && paths.length === 0);
  await page.fill('#ws-say-roomId', 'lobby 1');
  check('the address follows the parameter', (await page.inputValue('[data-testid="ws-url-say"]')) === `ws://127.0.0.1:${wsPort}/rooms/lobby%201`);
  await page.click('[data-testid="ws-connect-say"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="ws-log-say"]')?.textContent.includes('welcome'));
  check('connecting shows what the server sends', (await page.textContent('[data-testid="ws-status-say"]')).trim() === 'Connected' && paths[0] === '/rooms/lobby%201' && (await page.textContent('[data-testid="ws-log-say"]')).includes('"room": "/rooms/lobby%201"'));
  check('the message starts as the example from the spec', (await page.inputValue('#ws-message-say')).includes('"text": "hello"'));
  await page.click('[data-testid="ws-send-say"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="ws-log-say"]')?.textContent.includes('echo'));
  const wsLog = await page.textContent('[data-testid="ws-log-say"]');
  check('a sent message and its answer are logged', wsLog.includes('↑ sent') && wsLog.includes('↓ received') && wsLog.includes('"got"'), wsLog.slice(0, 300));
  await page.click('[data-testid="ws-disconnect-say"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="ws-status-say"]')?.textContent.trim() === 'Not connected');
  check('disconnecting closes the connection and says so', (await page.textContent('[data-testid="ws-log-say"]')).includes('Closed (1000)') && (await page.isDisabled('[data-testid="ws-send-say"]')));
  await page.click('[data-testid="try-listen"]');
  check('a receive-only channel has no message box', (await page.locator('#ws-message-listen').count()) === 0 && (await page.locator('[data-testid="ws-connect-listen"]').count()) === 1);
  wsServer.close();
}

// Embedded in an application that has its own layout and its own hash router.
{
  const host = await browser.newPage();
  const hostErrors = [];
  host.on('pageerror', (e) => hostErrors.push(e.message));
  host.on('console', (m) => m.type() === 'error' && hostErrors.push(m.text()));
  await host.setViewportSize({ width: 1500, height: 900 });
  await host.goto(`${server.url}/examples/embedded.html#/docs`);
  await host.waitForSelector('#docs .intro h1');
  const box = () => host.evaluate(() => {
    const root = document.querySelector('#docs .kagger').getBoundingClientRect();
    const inside = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.left >= root.left - 1 && r.right <= root.right + 1 && r.top >= root.top - 1 && r.bottom <= root.bottom + 1;
    };
    return {
      hash: location.hash, pageScroll: window.scrollY, title: document.title, htmlClass: document.documentElement.className,
      boxScroll: document.querySelector('#docs .kagger-scroll').scrollTop, sidebar: inside('#docs .sidebar'), topbar: inside('#docs .topbar'),
      overlay: inside('#docs .overlay'), menu: inside('#docs .select-menu'), rootWidth: Math.round(root.width),
    };
  });
  let at = await box();
  check('embedded: the page title, the page class and the address are left alone', at.title === 'Acme dashboard' && at.htmlClass === '' && at.hash === '#/docs', JSON.stringify(at));
  check('embedded: the sidebar and top bar sit inside the box it was given', at.sidebar === true && at.topbar === true && at.rootWidth < 1300, JSON.stringify(at));
  await host.click('#docs .sidebar [data-nav="op-createreservation"]');
  await host.waitForFunction(() => document.querySelector('#docs .kagger-scroll').scrollTop > 500);
  at = await box();
  check('embedded: navigating scrolls the box, not the page, and the host hears about it', at.pageScroll === 0 && at.boxScroll > 500 && at.hash === '#/docs/op-createreservation', JSON.stringify(at));
  await host.click('#docs .type-link');
  await host.waitForFunction(() => location.hash.startsWith('#/docs/schema-'));
  check('embedded: links between sections do not take over the hash', (await box()).hash.startsWith('#/docs/schema-'));
  // A jump holds its place for a moment while sections settle; let that pass before scrolling by hand.
  await host.waitForTimeout(900);
  await host.evaluate(() => document.querySelector('#docs .kagger-scroll').scrollTo(0, 0));
  await host.waitForFunction(() => location.hash === '#/docs/intro');
  check('embedded: scrolling reports the section in view', true);
  await host.click('#docs [data-testid="authorize"]');
  await host.waitForSelector('#docs [role="dialog"]');
  at = await box();
  check('embedded: dialogs stay inside the box', at.overlay === true, JSON.stringify(at));
  await host.keyboard.press('Escape');
  await host.click('#docs [data-testid="try-listcampsites"]');
  await host.locator('#docs #op-listcampsites .console-form button.select').first().click();
  await host.waitForSelector('#docs .select-menu');
  at = await box();
  const aligned = await host.evaluate(() => {
    const trigger = document.querySelector('#docs #op-listcampsites .console-form button.select').getBoundingClientRect();
    const menu = document.querySelector('#docs .select-menu').getBoundingClientRect();
    return Math.abs(menu.left - trigger.left) < 3 && (Math.abs(menu.top - trigger.bottom) < 8 || Math.abs(menu.bottom - trigger.top) < 8);
  });
  check('embedded: menus open beside their control', at.menu === true && aligned, JSON.stringify(at));
  await host.keyboard.press('Escape');
  // The host's router can move Kagger, and its shortcuts stay out of the host's way.
  await host.evaluate(() => (location.hash = '#/docs/op-getcampsite'));
  await host.waitForFunction(() => { const el = document.querySelector('#docs #op-getcampsite'); const root = document.querySelector('#docs .kagger-scroll'); return el && Math.abs(el.getBoundingClientRect().top - root.getBoundingClientRect().top - 80) < 4; });
  check('embedded: the section option moves it from the host\'s router', true);
  await host.click('.app-header');
  await host.keyboard.press('/');
  check('embedded: shortcuts are ignored while the focus is in the host', (await host.locator('#docs .palette').count()) === 0);
  // A narrow box gets the phone layout even though the window is wide.
  await host.evaluate(() => (document.querySelector('.app-nav').style.width = '900px', document.body.style.gridTemplateColumns = '900px minmax(0, 1fr)'));
  await host.waitForFunction(() => getComputedStyle(document.querySelector('#docs .sidebar')).visibility === 'hidden');
  at = await box();
  check('embedded: the layout follows the width of the box, not the window', at.rootWidth < 620 && (await host.isVisible('#docs .menu-button, #docs [aria-controls="kagger-nav"]')), JSON.stringify(at));
  await host.evaluate(() => (location.hash = '#/overview'));
  check('embedded: leaving the docs page works, with no errors on the host', (await host.isHidden('#docs')) && hostErrors.length === 0, hostErrors.join(' | '));
  await host.close();
}

// Server variables can be changed from the Environments dialog.
await page.evaluate(() => window.instance.update({ persist: false, spec: { openapi: '3.0.3', info: { title: 'Regions', version: '1' }, servers: [{ url: 'https://{region}.api.example/{version}', description: 'Cloud', variables: { region: { default: 'eu', enum: ['eu', 'us'] }, version: { default: 'v1' } } }], paths: { '/ping': { get: { summary: 'Ping', responses: { 200: { description: 'ok' } } } } } } }));
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Regions');
check('server variables start at their defaults', (await page.textContent('.code-body')).includes('https://eu.api.example/v1/ping'));
await page.click('[data-testid="environment"]');
await page.click('.select-menu [data-value="__manage"]');
await page.click('[id="server-var-https://eu.api.example/v1-region"]');
await page.click('.select-menu [data-value="us"]');
await page.fill('[id="server-var-https://eu.api.example/v1-version"]', 'v2');
check('the dialog previews the resolved URL', (await page.textContent('.env-list li code')) === 'https://us.api.example/v2');
await page.click('.dialog button[type="submit"]');
check('changed server variables apply to requests', (await page.textContent('.code-body')).includes('https://us.api.example/v2/ping'));

// confirmRequests: guarded servers ask for anything that changes data; false never asks.
const guardedSpec = { openapi: '3.0.3', info: { title: 'Guarded', version: '1' }, servers: [{ url: 'https://prod.invalid', description: 'Production' }], paths: { '/things': { post: { summary: 'Create', responses: { 201: { description: 'ok' } } }, get: { summary: 'List', responses: { 200: { description: 'ok' } } }, delete: { summary: 'Wipe', responses: { 204: { description: 'ok' } } } } } };
await page.evaluate((spec) => window.instance.update({ spec, confirmRequests: { servers: ['production'] }, persist: false }), guardedSpec);
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Guarded');
await page.click('[data-testid="try-post-things"]');
await page.click('[data-testid="send-post-things"]');
await page.waitForSelector('.confirm');
check('a guarded server asks before a POST', (await page.textContent('.confirm h2')) === 'Send this POST to Production?');
await page.click('[data-testid="confirm-cancel"]');
await page.click('[data-testid="try-get-things"]');
await page.click('[data-testid="send-get-things"]');
await page.waitForSelector('#op-get-things .live-error, [data-testid="live-get-things"]');
check('a guarded server does not ask for a GET', (await page.locator('.confirm').count()) === 0);
await page.evaluate((spec) => window.instance.update({ spec, confirmRequests: false, persist: false }), guardedSpec);
await page.waitForTimeout(200);
await page.click('[data-testid="send-delete-things"]', { timeout: 2000 }).catch(async () => { await page.click('[data-testid="try-delete-things"]'); await page.click('[data-testid="send-delete-things"]'); });
await page.waitForSelector('#op-delete-things .live-error, [data-testid="live-delete-things"]');
check('confirmRequests: false never asks, even for DELETE', (await page.locator('.confirm').count()) === 0);
await page.evaluate(() => window.instance.unmount());
check('unmount() removes the UI', (await page.locator('.kagger').count()) === 0);

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
server.close();
process.exit(results.every(Boolean) ? 0 : 1);
