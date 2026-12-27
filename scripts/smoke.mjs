// End-to-end smoke test: drives the running dev server in a real browser.
// Usage: start `npm run dev`, then `npm run smoke [baseUrl] [screenshotDir]`.
import { engine, isChrome, launch } from './browser.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://localhost:5173/';
const shots = process.argv[3];
if (shots) mkdirSync(shots, { recursive: true });
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null);

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// The browser logs every non-2xx response as an error; the 401, 400 and 404 here are deliberate.
page.on('console', (m) => m.type() === 'error' && !/status of 40[014]/.test(m.text()) && errors.push(m.text()));

const topOf = (id) => page.evaluate((x) => Math.round(document.getElementById(x).getBoundingClientRect().top), id);

// Only Chromium lets a test read the clipboard, so the copy checks run there.
if (isChrome) await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
console.log(`Browser: ${engine}`);
const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
/** Chooses from one of Kagger's custom selects: by option value, by `{ text }`, or by position. */
const pick = async (selector, choice) => {
  await page.click(selector);
  const options = page.locator('.select-menu [role="option"]');
  const option =
    typeof choice === 'number' ? options.nth(choice) : typeof choice === 'string' ? page.locator(`.select-menu [data-value="${choice}"]`) : options.filter({ hasText: choice.text });
  await option.click();
};

await page.goto(base);
await page.waitForSelector('.intro h1');
check('renders the spec title', (await page.textContent('.intro h1')) === 'Trailhead API');
check('lists every operation', (await page.locator('.op').count()) === 12, `${await page.locator('.op').count()} sections`);
check('sidebar has every operation', (await page.locator('.sidebar .nav-link').count()) === 27);
await shot(page, '1-light');

// Public endpoint: send without credentials.
await page.click('[data-testid="try-listcampsites"]');
await page.click('[data-testid="send-listcampsites"]');
await page.waitForSelector('[data-testid="live-listcampsites"]');
check('public GET returns 200', (await page.textContent('[data-testid="live-listcampsites"] .status')).startsWith('200'));

// Required path parameter is validated before sending.
await page.click('[data-testid="try-getcampsite"]');
await page.fill('#getcampsite-path\\:campsiteId', '');
await page.click('[data-testid="send-getcampsite"]');
check('blocks a request missing a required parameter', await page.locator('#op-getcampsite .form-error').isVisible());
await page.fill('#getcampsite-path\\:campsiteId', 'cs_lakeshore');
await page.click('[data-testid="send-getcampsite"]');
await page.waitForSelector('[data-testid="live-getcampsite"]');
const campsite = await page.textContent('#op-getcampsite .code-card:last-child .code-body');
check('path parameter reaches the server', campsite.includes('"Lakeshore"'));
check('a conforming response is confirmed against the spec', (await page.textContent('#op-getcampsite .validation')).includes('Matches the documented 200 response'));

// Response validation: a body that drifts from the spec is called out.
await page.route('**/mock/v1/campsites/cs_drift', (route) =>
  route.fulfill({ json: { id: 42, name: 'Drift', region: 'north', kind: 'yurt', capacity: 4 } }),
);
await page.fill('#getcampsite-path\\:campsiteId', 'cs_drift');
await page.click('[data-testid="send-getcampsite"]');
await page.waitForSelector('#op-getcampsite .validation.is-mismatch');
const drift = await page.textContent('#op-getcampsite .validation');
check('differences from the documented schema are listed', drift.includes('3 differences') && drift.includes('price_per_night is required but missing') && drift.includes('id expected string, got integer') && drift.includes('"yurt" is not one of the allowed values'), drift);
await shot(page, '3c-validation');
await page.fill('#getcampsite-path\\:campsiteId', 'cs_missing');
await page.click('[data-testid="send-getcampsite"]');
await page.waitForSelector('#op-getcampsite .validation.is-match');
check('documented error responses validate too', (await page.textContent('#op-getcampsite .validation')).includes('documented 404'));
await page.fill('#getcampsite-path\\:campsiteId', 'cs_lakeshore');
await page.click('[data-testid="send-getcampsite"]');
await page.waitForSelector('#op-getcampsite .validation.is-match:has-text("200")');

// Protected endpoint: 401 first, then 201 once authorized.
await page.click('[data-testid="try-createreservation"]');
await page.click('[data-testid="send-createreservation"]');
await page.waitForSelector('[data-testid="live-createreservation"]');
check('protected POST without a token returns 401', (await page.textContent('[data-testid="live-createreservation"] .status')).startsWith('401'));

await page.click('[data-testid="authorize"]');
await page.fill('#auth-bearerAuth', 'demo-token');
await shot(page, '2-authorize');
await page.click('.dialog button[type="submit"]');
const snippet = await page.textContent('#op-createreservation .code-card .code-body');
check('code sample picks up the token', snippet.includes('Bearer demo-token'));
await page.click('[data-testid="send-createreservation"]');
await page.waitForFunction(() => document.querySelector('[data-testid="live-createreservation"] .status')?.textContent.startsWith('201'));
check('protected POST with a token returns 201', true);
const created = await page.textContent('#op-createreservation .code-card:last-child .code-body');
check('JSON body was sent', created.includes('"campsite_id": "cs_pine_ridge"'));
await page.locator('#op-createreservation').scrollIntoViewIfNeeded();
await shot(page, '3-try-it');

// File upload: multipart form with a file picker, then an image and a PDF coming back.
await page.click('[data-testid="try-uploadcampsitephoto"]');
await page.click('[data-testid="send-uploadcampsitephoto"]');
check('upload is blocked until the required file is chosen', (await page.textContent('#op-uploadcampsitephoto .form-error')).includes('photo'));
await page.setInputFiles('#uploadcampsitephoto-form-photo', { name: 'ridge.png', mimeType: 'image/png', buffer: Buffer.from('not really a png, 30 bytes long') });
check('the file picker shows the chosen file', (await page.textContent('#op-uploadcampsitephoto .file-list')).includes('ridge.png') && (await page.textContent('#op-uploadcampsitephoto .file-size')) === '31 B');
await pick('#uploadcampsitephoto-form-season', 'autumn');
check('custom select shows the chosen value', (await page.textContent('#uploadcampsitephoto-form-season')).trim() === 'autumn');
check('code sample shows the chosen file', (await page.textContent('#op-uploadcampsitephoto .code-card .code-body')).includes("-F 'photo=@ridge.png'"));
await page.click('[data-testid="send-uploadcampsitephoto"]');
await page.waitForSelector('[data-testid="live-uploadcampsitephoto"]');
const uploaded = await page.textContent('#op-uploadcampsitephoto .code-card:last-child .code-body');
check('multipart upload reaches the server with its fields', uploaded.includes('"filename": "ridge.png"') && uploaded.includes('"bytes": 31') && uploaded.includes('"season": "autumn"') && uploaded.includes('Sunrise over the ridge'), uploaded.replace(/\s+/g, ' '));

await page.click('[data-testid="try-getcampsitephoto"]');
await page.click('[data-testid="send-getcampsitephoto"]');
await page.waitForSelector('#op-getcampsitephoto .live-binary img');
check('image responses are previewed', await page.evaluate(() => { const img = document.querySelector('#op-getcampsitephoto .live-binary img'); return img.decode().then(() => img.naturalWidth === 240, () => false); }));
await page.locator('#op-getcampsitephoto').scrollIntoViewIfNeeded();
await shot(page, '3b-image');

await page.click('[data-testid="try-downloadreceipt"]');
await page.click('[data-testid="send-downloadreceipt"]');
await page.waitForSelector('#op-downloadreceipt .live-binary');
const [download] = await Promise.all([page.waitForEvent('download'), page.click('#op-downloadreceipt .live-download')]);
check('binary responses can be downloaded under their filename', download.suggestedFilename() === 'receipt-rs_1001.pdf' && (await page.textContent('#op-downloadreceipt .live-binary')).includes('application/pdf'));

// Custom controls: keyboard-driven select, calendar, and clearing a chosen file.
await page.click('[data-testid="try-listreservations"]');
await page.focus('#listreservations-query\\:status');
await page.keyboard.press('ArrowDown');
await page.keyboard.type('conf');
await page.keyboard.press('Enter');
check('selects work from the keyboard, with type-to-jump', (await page.textContent('#listreservations-query\\:status')).trim() === 'confirmed' && (await page.textContent('#op-listreservations .code-card .code-body')).includes('status=confirmed'));
await page.click('#op-listreservations .date-trigger >> nth=0');
await page.click('.date-panel .date-nav >> nth=1');
const target = await page.locator('.date-panel .date-day').nth(14).getAttribute('data-date');
await page.locator('.date-panel .date-day').nth(14).click();
check('picking a day in the calendar fills the date', /^\d{4}-\d{2}-15$/.test(target) && (await page.inputValue('#listreservations-query\\:from')) === target && (await page.locator('.date-panel').count()) === 0, target);
await page.click('#op-listreservations .date-trigger >> nth=1');
await page.focus('.date-panel .date-day[tabindex="0"]');
await page.keyboard.press('ArrowRight');
await page.keyboard.press('Enter');
await page.fill('.date-panel input[aria-label="Hour"]', '14');
await page.fill('.date-panel input[aria-label="Minute"]', '5');
await shot(page, '3d-date');
await page.click('.date-panel .date-done');
check('date-time fields get an ISO timestamp', /^\d{4}-\d{2}-\d{2}T14:05:00Z$/.test(await page.inputValue('#listreservations-query\\:created_after')), await page.inputValue('#listreservations-query\\:created_after'));
await page.click('#op-uploadcampsitephoto .file-clear');
check('a chosen file can be removed', (await page.locator('#op-uploadcampsitephoto .file-list').count()) === 0 && (await page.textContent('#op-uploadcampsitephoto .code-card .code-body')).includes('photo=@file'));

// JSON body editor: highlighting, live validation and property-name completion.
check('the JSON editor highlights the body', (await page.locator('#op-createreservation .json-editor-highlight .tk-key').count()) > 5 && (await page.textContent('#op-createreservation .json-editor-status')).includes('fits the documented schema'));
await page.fill('#createreservation-body', '{\n  "campsite_id": "cs_pine_ridge",\n  "guests": "three"\n}');
const editorStatus = await page.textContent('#op-createreservation .json-editor-status');
check('the body is checked against the schema while typing', editorStatus.includes('guests expected integer, got string') && editorStatus.includes('check_in is required but missing'), editorStatus);
await page.fill('#createreservation-body', '{\n  "campsite_id": "cs_pine_ridge",\n  "guests": 2,\n}');
check('invalid JSON is located', (await page.textContent('#op-createreservation .json-editor-status')).includes('unexpected "}" at line 4, column 1'));
await page.fill('#createreservation-body', '{\n  "campsite_id": "cs_pine_ridge",\n  "check_in": "2026-07-03",\n  "check_out": "2026-07-06",\n  "guests": 2\n}');
await page.focus('#createreservation-body');
await page.evaluate(() => { const el = document.querySelector('#createreservation-body'); const at = el.value.lastIndexOf('2') + 1; el.setSelectionRange(at, at); });
await page.keyboard.type(',');
await page.keyboard.press('Enter');
await page.keyboard.type('"no');
await page.waitForSelector('#op-createreservation .json-suggest');
check('property names are suggested from the schema', (await page.locator('#op-createreservation .json-suggest code').first().textContent()) === 'notes');
await page.keyboard.press('Enter');
await page.keyboard.type('late');
check('accepting a suggestion completes the property', (await page.inputValue('#createreservation-body')).includes('  "guests": 2,\n  "notes": "late"\n}') && (await page.textContent('#op-createreservation .json-editor-status')).includes('fits the documented schema'), JSON.stringify(await page.inputValue('#createreservation-body')));
await shot(page, '3f-editor');

// Request chaining: save a value from one response and use it in another request.
await page.click('[data-testid="capture-open-createreservation"]');
await pick('[data-testid="capture-path-createreservation"]', 'id');
check('a variable name is suggested from the path', (await page.inputValue('[data-testid="capture-name-createreservation"]')) === 'id');
await page.fill('[data-testid="capture-name-createreservation"]', 'reservation_id');
await page.click('[data-testid="capture-save-createreservation"]');
const savedId = (await page.textContent('#op-createreservation .code-card:last-child .code-body')).match(/"id": "(rs_\d+)"/)[1];
await page.click('[data-testid="try-getreservation"]');
await page.fill('#getreservation-path\\:reservationId', '{{reservation_id}}');
check('a saved variable is filled into the code sample', (await page.textContent('#op-getreservation .code-card .code-body')).includes(`/reservations/${savedId}'`), savedId);
await page.click('[data-testid="send-getreservation"]');
await page.waitForSelector('[data-testid="live-getreservation"]');
check('a saved variable is sent in the request', (await page.textContent('#op-getreservation .code-card:last-child .code-body')).includes(`"id": "${savedId}"`));
await page.click('[data-testid="send-createreservation"]');
// While the request is in flight the panel shows the example again, so wait for a live response with a new id.
await page.waitForFunction((old) => {
  const body = document.querySelector('#op-createreservation .code-card:last-child .code-body')?.textContent ?? '';
  return document.querySelector('[data-testid="live-createreservation"]') && /"id": "rs_\d+"/.test(body) && !body.includes(`"id": "${old}"`);
}, savedId);
const nextId = (await page.textContent('#op-createreservation .code-card:last-child .code-body')).match(/"id": "(rs_\d+)"/)[1];
check('a kept-updated variable follows the next response', nextId !== savedId && (await page.textContent('#op-getreservation .code-card .code-body')).includes(`/reservations/${nextId}'`), `${savedId} → ${nextId}`);
await pick('[data-testid="environment"]', '__variables');
check('variables can be reviewed in a dialog', (await page.inputValue('.dialog .env-row input[aria-label="Name"]')) === 'reservation_id' && (await page.inputValue('.dialog .env-row input[aria-label="Value"]')) === nextId);
await page.keyboard.press('Escape');
await page.fill('#getreservation-path\\:reservationId', 'rs_1001');

// Copying: the request as sent (with the real token), and links to sections.
if (isChrome) {
  await page.click('[data-testid="copy-curl-createreservation"]');
  const copiedCurl = await clipboard();
  check('"Copy as cURL" copies the request that was sent', copiedCurl.startsWith("curl -X POST 'http") && copiedCurl.includes("-H 'Authorization: Bearer demo-token'") && copiedCurl.includes('"campsite_id": "cs_pine_ridge"'));
  await page.hover('#op-createreservation .op-title');
  await page.click('#op-createreservation .op-title .copy-link');
  check('headings have a copy-link button', (await clipboard()) === `${base}#op-createreservation`, await clipboard());
}

// OAuth 2: authorization code with PKCE runs in a popup against the mock provider.
await page.click('[data-testid="authorize"]');
await page.click('[data-testid="oauth-open-oauth"]');
await page.fill('#oauth-oauth-client', 'demo-client');
await page.click('[data-testid="oauth-oauth"]');
await page.waitForSelector('.oauth-status.is-done, .oauth-status.is-error');
check('OAuth authorization code flow returns a token', (await page.inputValue('#auth-oauth')).startsWith('oauth_'), await page.textContent('.oauth-status'));
// A token from a sign-in is kept at once: closing the dialog with Escape must not lose it.
await page.keyboard.press('Escape');
await page.waitForSelector('[role="dialog"]', { state: 'detached' });
await page.click('[data-testid="authorize"]');
check('a token survives closing the dialog without saving', (await page.inputValue('#auth-oauth')).startsWith('oauth_'));
await page.click('[data-testid="oauth-open-oauth"]');
const firstToken = await page.inputValue('#auth-oauth');
// Client credentials: refused without a secret, accepted with one.
await pick('[data-testid="oauth-flow-oauth"]', 'clientCredentials');
await page.click('[data-testid="oauth-oauth"]');
await page.waitForSelector('.oauth-status.is-error');
check('OAuth errors from the provider are shown', (await page.textContent('.oauth-status')).includes('client secret is required'));
await page.fill('#oauth-oauth-secret', 's3cret');
await page.click('[data-testid="oauth-oauth"]');
await page.waitForSelector('.oauth-status.is-done');
const secondToken = await page.inputValue('#auth-oauth');
check('OAuth client credentials flow returns a token', secondToken.startsWith('oauth_') && secondToken !== firstToken);
// Device flow: a code to enter elsewhere, then the token arrives once it is approved.
await pick('[data-testid="oauth-flow-oauth"]', 'deviceCode');
await page.click('[data-testid="oauth-oauth"]');
await page.waitForSelector('[data-testid="oauth-device-oauth"]');
check('the device flow shows the code to enter', (await page.textContent('.oauth-code')) === 'WDJB-MJHT' && (await page.getAttribute('.oauth-device a', 'href')) === 'https://trailhead.example/activate');
await page.waitForFunction((before) => document.querySelector('#auth-oauth').value !== before && document.querySelector('.oauth-status.is-done'), secondToken, { timeout: 8000 });
check('the device flow polls until approved', (await page.inputValue('#auth-oauth')).startsWith('oauth_') && (await page.locator('[data-testid="oauth-device-oauth"]').count()) === 0);
await shot(page, '2b-oauth');
await page.click('.dialog button[type="submit"]');

// History: a past request can be loaded back, and typed values survive a reload.
await page.click('[data-testid="history"]');
const historyRows = await page.locator('.history-item').allTextContents();
check('history lists sent requests, newest first', historyRows.length >= 6 && historyRows[0].includes('/reservations') && historyRows.some((row) => row.includes('/receipt')), `${historyRows.length} entries`);
await page.locator('.history-item', { hasText: 'cs_lakeshore' }).first().click();
await page.waitForFunction(() => location.hash === '#op-getcampsite');
await page.waitForSelector('[data-testid="live-getcampsite"] .live-meta:has-text("just now")');
check('picking a history entry restores inputs and response', (await page.inputValue('#getcampsite-path\\:campsiteId')) === 'cs_lakeshore' && (await page.textContent('#op-getcampsite .code-card:last-child .code-body')).includes('"Lakeshore"') && (await page.textContent('[data-testid="live-getcampsite"] .live-meta')).includes('just now'));
await page.fill('#getcampsite-path\\:campsiteId', 'cs_summit');
await page.waitForTimeout(600);
await page.reload();
await page.waitForSelector('.intro h1');
await page.click('[data-testid="try-getcampsite"]');
check('typed values survive a reload', (await page.inputValue('#getcampsite-path\\:campsiteId')) === 'cs_summit');
await page.locator('#op-getcampsite .console-actions button', { hasText: 'Reset' }).click();
check('resetting saved inputs asks first', (await page.textContent('.confirm h2')) === 'Reset this request?');
await page.click('[data-testid="confirm-cancel"]');
check('cancelling the prompt keeps the inputs', (await page.inputValue('#getcampsite-path\\:campsiteId')) === 'cs_summit');
await page.locator('#op-getcampsite .console-actions button', { hasText: 'Reset' }).click();
await page.click('[data-testid="confirm-ok"]');
check('reset returns to the spec example', (await page.inputValue('#getcampsite-path\\:campsiteId')) === 'cs_pine_ridge');
await page.click('[data-testid="history"]');
check('history survives a reload', (await page.locator('.history-item').count()) >= 6);
await page.keyboard.press('Escape');

// Collections: save a request by name, import a cURL command, load one back, export.
await page.click('[data-testid="try-createreservation"]');
await page.fill('#createreservation-body', '{\n  "campsite_id": "cs_lakeshore",\n  "check_in": "2026-09-01",\n  "check_out": "2026-09-03",\n  "guests": 6\n}');
await page.click('[data-testid="save-createreservation"]');
await page.fill('[data-testid="confirm-input"]', 'Lakeshore for six');
await page.keyboard.press('Enter');
await page.click('[data-testid="history"]');
check('a saved request is listed by name', (await page.textContent('.dialog .history-name')) === 'Lakeshore for six' && (await page.textContent('[data-testid="requests-tab-saved"]')) === 'Saved (1)');
await page.click('[data-testid="import-open"]');
await page.fill('#import-text', "curl 'https://api.trailhead.example/v1/campsites?region=east&limit=3' -H 'Authorization: Bearer nope'\ncurl -X POST https://api.trailhead.example/v1/unknown");
await page.click('[data-testid="import-run"]');
const importMessage = await page.textContent('.import-result');
check('cURL commands are imported, and unmatched ones reported', importMessage.includes('1 request imported, 1 skipped') && importMessage.includes('POST https://api.trailhead.example/v1/unknown'), importMessage);
const [exported] = await Promise.all([page.waitForEvent('download'), page.locator('.dialog button', { hasText: 'Export' }).click()]);
const exportedFile = JSON.parse(readFileSync(await exported.path(), 'utf8'));
check('the collection exports to a file', exported.suggestedFilename() === 'trailhead-api-requests.json' && exportedFile.kagger === 1 && exportedFile.requests.length === 2 && exportedFile.requests[0].path === '/campsites');
await page.locator('.dialog .history-item', { hasText: 'List campsites (imported)' }).click();
await page.waitForFunction(() => location.hash === '#op-listcampsites');
await page.waitForSelector('#listcampsites-query\\:limit');
check('an imported request loads into the console', (await page.inputValue('#listcampsites-query\\:limit')) === '3' && (await page.textContent('#listcampsites-query\\:region')).trim() === 'east' && (await page.textContent('#op-listcampsites .code-card .code-body')).includes('region=east&limit=3'));
await page.click('[data-testid="history"]');
await page.locator('.dialog .history-item', { hasText: 'Lakeshore for six' }).click();
await page.waitForFunction(() => location.hash === '#op-createreservation');
check('a saved request loads its body back', (await page.inputValue('#createreservation-body')).includes('"guests": 6'));
await page.click('[data-testid="history"]');
await page.click('.dialog [aria-label="Delete Lakeshore for six"]');
await page.click('[data-testid="confirm-ok"]');
check('deleting a saved request asks first, then removes it', (await page.textContent('[data-testid="requests-tab-saved"]')) === 'Saved (1)');
await page.click('[data-testid="run-all"]');
await page.waitForFunction(() => /passed/.test(document.querySelector('[data-testid="run-report"] .run-summary')?.textContent ?? ''));
check('"Run all" sends the saved requests and checks them against the spec', (await page.textContent('[data-testid="run-report"] .run-summary')) === '1 passed, 0 failed' && (await page.textContent('[data-testid="run-report"] .run-meta')).startsWith('200'), await page.textContent('[data-testid="run-report"]'));
await page.keyboard.press('Escape');

// Critical actions ask first, in Kagger's own prompt.
let deletes = 0;
page.on('request', (r) => r.method() === 'DELETE' && deletes++);
await page.click('[data-testid="try-cancelreservation"]');
await page.click('[data-testid="send-cancelreservation"]');
await page.waitForSelector('.confirm');
check('sending a DELETE asks for confirmation', (await page.getAttribute('.confirm', 'role')) === 'alertdialog' && (await page.textContent('.confirm-subject')).includes('DELETE http') && (await page.textContent('.confirm-subject')).includes('/reservations/rs_1001'));
check('the safe choice has focus in a destructive prompt', (await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))) === 'confirm-cancel');
await page.waitForTimeout(250); // let the prompt finish fading in
await shot(page, '3e-confirm');
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
check('cancelling sends nothing', deletes === 0 && (await page.locator('.confirm').count()) === 0 && (await page.locator('[data-testid="live-cancelreservation"]').count()) === 0);
await page.click('[data-testid="send-cancelreservation"]');
await page.check('.confirm-remember input');
await page.click('[data-testid="confirm-ok"]');
await page.waitForSelector('[data-testid="live-cancelreservation"]');
// The mock keeps state between runs, so the reservation may already be gone (404).
check('confirming sends the DELETE', deletes === 1 && /^(204|404)/.test(await page.textContent('[data-testid="live-cancelreservation"] .status')));
await page.click('[data-testid="send-cancelreservation"]');
await page.waitForTimeout(400);
check('"Don\'t ask again" skips the prompt for the rest of the tab', deletes === 2 && (await page.locator('.confirm').count()) === 0);
await page.click('[data-testid="history"]');
await page.click('[data-testid="requests-tab-history"]');
await page.locator('.dialog button', { hasText: 'Clear history' }).click();
await page.keyboard.press('Escape');
check('Escape cancels the prompt but keeps the dialog under it', (await page.locator('.confirm').count()) === 0 && (await page.locator('.history-item').count()) > 0);
await page.keyboard.press('Escape');

// Environments: a custom base URL with its own (empty) credentials.
await pick('[data-testid="environment"]', '__manage');
await page.click('[data-testid="env-add"]');
await page.fill('.env-row input[aria-label="Name"]', 'Elsewhere');
await page.fill('.env-row input[aria-label="Base URL"]', 'ftp://nope');
await page.click('.dialog button[type="submit"]');
check('invalid environment URLs are rejected', (await page.textContent('.dialog .form-error')).includes('http or https'));
await page.fill('.env-row input[aria-label="Base URL"]', `${base}mock/elsewhere/`);
await page.click('.dialog button[type="submit"]');
await pick('[data-testid="environment"]', { text: 'Elsewhere' });
check('switching environment changes the base URL', (await page.textContent('#op-listcampsites .code-card .code-body')).includes('/mock/elsewhere/campsites'));
check('each environment has its own credentials', (await page.textContent('[data-testid="authorize"]')).trim() === 'Authorize');
await page.reload();
await page.waitForSelector('.intro h1');
check('the chosen environment survives a reload', (await page.textContent('#op-listcampsites .code-card .code-body')).includes('/mock/elsewhere/campsites'));
await pick('[data-testid="environment"]', 0);
check('switching back restores the credentials', (await page.textContent('[data-testid="authorize"]')).trim() === 'Authorized' && (await page.textContent('#op-listreservations .code-card .code-body')).includes('Bearer demo-token'));

// A sample written in the spec is shown first, with the generated ones still a tab away.
check('spec-provided code samples come first', (await page.textContent('#op-getcurrentguest [aria-label="Language"] .tab.is-active')) === 'Trailhead SDK' && (await page.textContent('#op-getcurrentguest .code-card .code-body')).includes("trailhead.guests.me()"));
await page.locator('#op-getcurrentguest [aria-label="Language"] .tab', { hasText: 'Python' }).click();
check('a generated language can still be chosen on that endpoint', (await page.textContent('#op-getcurrentguest .code-card .code-body')).includes('requests.get('));
await page.locator('#op-getcurrentguest [aria-label="Language"] .tab', { hasText: 'cURL' }).click();

// Code samples: eight languages, and the choice applies everywhere and is remembered.
check('eight sample languages are offered', (await page.locator('#op-listcampsites [aria-label="Language"] .tab').allTextContents()).join(',') === 'cURL,JavaScript,Python,Go,Java,PHP,Ruby,C#');
await page.locator('#op-listcampsites .code-card .tab', { hasText: 'Go' }).click();
check('the language choice applies to every endpoint', (await page.textContent('#op-getcampsite .code-card .code-body')).includes('http.NewRequest("GET"'));
await page.reload();
await page.waitForSelector('.intro h1');
check('the language choice is remembered', (await page.textContent('#op-listcampsites .code-card .code-body')).startsWith('package main'));
await page.locator('#op-listcampsites .code-card .tab', { hasText: 'cURL' }).click();

// Search palette.
await page.keyboard.press('ControlOrMeta+k');
await page.fill('.palette input', 'purchase_order');
const fieldHits = await page.locator('.palette-item').allTextContents();
check('search finds fields inside bodies and schemas', fieldHits.some((t) => t.includes('InvoicePayment') && t.includes('field')) && fieldHits.some((t) => t.includes('Create a reservation')), fieldHits.join(' | '));
check('search highlights the match', (await page.locator('.palette-item mark').first().textContent()) === 'purchase_order');
await page.fill('.palette input', 'settles');
check('search finds words in descriptions', (await page.textContent('.palette-item .palette-context')).includes('once payment settles'));
await page.waitForTimeout(300); // let the dialog finish fading in before the screenshot
await shot(page, '4-search');
await page.fill('.palette input', 'cancel');
check('search ranks the endpoint with a matching title first', (await page.locator('.palette-item .palette-title').first().textContent()) === 'Cancel a reservation');
await page.keyboard.press('Enter');
await page.waitForFunction(() => location.hash === '#op-cancelreservation');
check('search jumps to the endpoint', true);

// Nested schema expands.
await page.locator('#op-createreservation .expander').first().click();
check('nested schema shows variants', (await page.locator('#op-createreservation .variant-tab').count()) === 2);

// Named examples and callbacks.
await page.click('[data-testid="try-createreservation"]');
await pick('#op-createreservation .example-select', 'invoice');
check('picking a named example fills the body', (await page.inputValue('#createreservation-body')).includes('"purchase_order": "PO-7731"'));
await page.locator('#op-createreservation .response-head', { hasText: 'reservationConfirmed' }).click();
check('callbacks show their payload', (await page.locator('#op-createreservation .callback-body .field-name').allTextContents()).join(',') === 'event,reservation');

// Webhooks (OpenAPI 3.1) are documented but cannot be tried.
await page.goto(`${base}?spec=/tests/fixtures/openapi31.yaml`);
await page.waitForSelector('.intro h1');
check('webhooks get their own group', (await page.locator('.nav-group-title').allTextContents()).join(',') === 'General,Webhooks,Schemas');
check('webhooks have no console but show a payload', (await page.locator('#op-orderpaidwebhook .console').count()) === 0 && (await page.textContent('#op-orderpaidwebhook .code-title')) === 'Example payload');
await pick('#op-subscribe .code-select', 'refunded');
check('response examples can be switched', (await page.textContent('#op-subscribe .code-card:last-child .code-body')).includes('order.refunded'));
await shot(page, '8-webhooks');

// A large spec renders lazily, and navigation still lands exactly.
execFileSync(process.execPath, [fileURLToPath(new URL('./make-large-spec.mjs', import.meta.url)), '600'], {
  stdio: ['ignore', openSync(fileURLToPath(new URL('../tests/fixtures/.large.json', import.meta.url)), 'w'), 'inherit'],
});
const started = Date.now();
await page.goto(`${base}?spec=/tests/fixtures/.large.json`);
await page.waitForSelector('.intro h1');
const loadMs = Date.now() - started;
const rendered = await page.locator('.op:not(.op-placeholder)').count();
check('large spec: only nearby sections are rendered', (await page.locator('.op').count()) === 600 && rendered < 20, `${rendered} of 600 rendered, ready in ${loadMs} ms`);
await page.locator('.sidebar .nav-link[data-nav="op-updateresource90"]').click();
await page.waitForTimeout(900);
check('large spec: sidebar jump lands on the endpoint', Math.abs((await topOf('op-updateresource90')) - 80) <= 2, `top ${await topOf('op-updateresource90')}px`);
check('large spec: the endpoint is rendered on arrival', (await page.locator('#op-updateresource90 .code-card').count()) > 0);
await page.evaluate(() => (location.hash = '#op-getresource60'));
await page.waitForTimeout(900);
check('large spec: hash changes are followed', Math.abs((await topOf('op-getresource60')) - 80) <= 2, `top ${await topOf('op-getresource60')}px`);
await page.goto('about:blank');
await page.goto(`${base}?spec=/tests/fixtures/.large.json#op-createresource30`);
await page.waitForSelector('.intro h1');
await page.waitForTimeout(1000);
check('large spec: deep links land on the endpoint', Math.abs((await topOf('op-createresource30')) - 80) <= 2, `top ${await topOf('op-createresource30')}px`);
await page.mouse.wheel(0, -3000);
await page.waitForTimeout(400);
check('large spec: schemas start collapsed', (await page.locator('.schema-section').count()) === 121 && (await page.locator('.schema-section-body').count()) === 0);
await page.evaluate(() => (location.hash = '#schema-resource7'));
await page.waitForSelector('#schema-resource7 .schema-section-body');
check('large spec: navigating to a schema opens it', (await page.locator('.schema-section-body').count()) === 1);
check('large spec: scrolling renders more sections', (await page.locator('.op:not(.op-placeholder)').count()) > 5);

// Schemas section: every named model, linked from the fields that use it.
await page.goto('about:blank');
await page.goto(base);
await page.waitForSelector('.intro h1');
check('schemas are listed in their own section', (await page.locator('.schema-section').count()) === 14 && (await page.locator('.sidebar .nav-schema').count()) === 14);
await page.locator('#op-listreservations .response-body .expander').first().click();
await page.locator('#op-listreservations .type-link', { hasText: 'PaymentMethod' }).first().click();
await page.waitForTimeout(900);
check('a field type links to its schema', (await page.evaluate(() => location.hash)) === '#schema-paymentmethod' && Math.abs((await topOf('schema-paymentmethod')) - 80) <= 2, `top ${await topOf('schema-paymentmethod')}px`);
check('the sidebar follows into schemas', (await page.textContent('.sidebar .nav-link.is-active')) === 'PaymentMethod');
await page.locator('#schema-paymentmethod .schema-section-body').scrollIntoViewIfNeeded();
await shot(page, '9-schemas');

// OpenID Connect: the provider's flows are discovered when signing in.
await page.goto(`${base}?spec=/tests/fixtures/oidc.yaml`);
await page.waitForSelector('.intro h1');
await page.click('[data-testid="authorize"]');
await page.click('[data-testid="oauth-open-sso"]');
await page.waitForSelector('#oauth-sso-client');
check('OpenID Connect discovery offers the provider\'s flows and scopes', (await page.locator('.oauth-scopes code').allTextContents()).join(',') === 'openid,profile' && (await page.textContent('[data-testid="oauth-flow-sso"]')).trim() === 'Authorization code');
await page.fill('#oauth-sso-client', 'demo-client');
await page.click('[data-testid="oauth-sso"]');
await page.waitForSelector('.oauth-status.is-done, .oauth-status.is-error');
check('signing in through a discovered flow returns a token', (await page.inputValue('#auth-sso')).startsWith('oauth_'), await page.textContent('.oauth-status'));
await page.click('.dialog button[type="submit"]');
await page.click('[data-testid="try-me"]');
await page.click('[data-testid="send-me"]');
await page.waitForSelector('[data-testid="live-me"]');
check('the discovered token is sent as a bearer token', (await page.textContent('[data-testid="live-me"] .status')).startsWith('200'));

// Spec health report (on in the standalone app).
await page.goto('about:blank');
await page.goto(base);
await page.waitForSelector('.intro h1');
check('the standalone app shows a spec health badge', (await page.textContent('[data-testid="lint-open"]')) === 'Spec health: 6 suggestions');
await page.click('[data-testid="lint-open"]');
check('the report lists issues by severity', (await page.locator('.lint-group li').count()) === 6 && (await page.textContent('.lint-group h3')).startsWith('Suggestions'));
await page.locator('.lint-where', { hasText: 'schema InvoicePayment' }).click();
await page.waitForTimeout(700);
check('an issue links to its section', (await page.evaluate(() => location.hash)) === '#schema-invoicepayment' && (await page.locator('.dialog').count()) === 0);

// What changed since the previous version.
await page.goto(`${base}?previous=/tests/fixtures/sample-previous.yaml`);
await page.waitForSelector('[data-testid="changes"]');
const changesText = await page.textContent('[data-testid="changes"]');
check('the page compares with a previous version', changesText.includes('What changed · 1.3.0 → 1.4.0') && changesText.includes('Endpoint removed') && changesText.includes('guests is now required') && (await page.getAttribute('[data-testid="changes"]', 'open')) !== null, changesText.slice(0, 120));
await page.locator('[data-testid="changes"] a.lint-where', { hasText: 'POST /campsites/{campsiteId}/photo' }).click();
await page.waitForTimeout(700);
check('a change links to its endpoint', (await page.evaluate(() => location.hash)) === '#op-uploadcampsitephoto');

// Print / PDF: every section is rendered, and the chrome is left out.
await page.goto(`${base}?spec=/tests/fixtures/.large.json&theme=dark`);
await page.waitForSelector('.intro h1');
await page.evaluate(() => (window.print = () => (window.printed = true)));
await page.click('[data-testid="print"]');
await page.waitForFunction(() => window.printed === true);
check('printing renders every lazy section and opens every schema', (await page.locator('.op-placeholder').count()) === 0 && (await page.locator('.schema-section-body').count()) === 121);
await page.emulateMedia({ media: 'print' });
const printed = await page.evaluate(() => ({
  hidden: ['.topbar', '.sidebar', '.console', '.print-button'].every((sel) => getComputedStyle(document.querySelector(sel)).display === 'none'),
  background: getComputedStyle(document.querySelector('.kagger')).backgroundColor,
  margin: getComputedStyle(document.querySelector('.main')).marginLeft,
}));
check('print styles drop the chrome and use light colours even in the dark theme', printed.hidden && printed.background === 'rgb(255, 255, 255)' && printed.margin === '0px', JSON.stringify(printed));
await page.emulateMedia({ media: 'screen' });
await page.goto(`${base}`);
await page.waitForSelector('.intro h1');
if (isChrome) {
  // Generating a PDF from a test is a Chromium-only capability.
  const pdf = await page.pdf({ format: 'A4' });
  check('the reference exports to PDF', pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 50_000, `${Math.round(pdf.length / 1024)} kB`);
}

// Signing in to the docs: a gate, the visitor's roles, and their token on the spec request.
{
  const specRequests = [];
  await page.route('**/roles-spec.json', (route) => {
    specRequests.push(route.request().headers().authorization ?? null);
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      openapi: '3.0.3', info: { title: 'Members only', version: '1' }, servers: [{ url: '/mock/v1' }], security: [{ sso: [] }],
      paths: {
        '/guests/me': { get: { operationId: 'me', summary: 'Me', responses: { 200: { description: 'ok' }, 401: { description: 'no' } } } },
        '/refunds': { post: { operationId: 'refund', summary: 'Refund', 'x-kagger-roles': ['support'], responses: { 200: { description: 'ok' } } } },
        '/purge': { delete: { operationId: 'purge', summary: 'Purge', 'x-kagger-roles': ['admin'], responses: { 200: { description: 'ok' } } } },
      },
      components: { securitySchemes: { sso: { type: 'http', scheme: 'bearer' } } },
    }) });
  });
  const issuer = encodeURIComponent(`${new URL(base).origin}/mock/v1`);
  await page.goto(`${base}?spec=/roles-spec.json&login=${issuer}&client=docs&loginRequired=1&loginScheme=sso`);
  await page.waitForSelector('[data-testid="sign-in-gate"]');
  check('a required sign-in shows a gate and loads nothing', specRequests.length === 0 && (await page.locator('.intro h1').count()) === 0);
  await page.click('[data-testid="sign-in"]');
  await page.waitForSelector('.intro h1');
  check('after signing in, the spec is fetched with the visitor\'s token', specRequests.length === 1 && /^Bearer oauth_/.test(specRequests[0] ?? ''), JSON.stringify(specRequests));
  check('the top bar says who is signed in', (await page.textContent('[data-testid="session"] .session-name')) === 'ada');
  check('the visitor\'s roles decide which endpoints are shown', (await page.locator('.op-title').allTextContents()).map((t) => t.trim()).join(',') === 'Me,Refund');
  await page.click('[data-testid="try-me"]');
  await page.click('[data-testid="send-me"]');
  await page.waitForSelector('[data-testid="live-me"]');
  check('the sign-in token is used by the console', (await page.textContent('[data-testid="live-me"] .status')).startsWith('200'), await page.textContent('[data-testid="live-me"] .status'));
  await page.reload();
  await page.waitForSelector('.intro h1');
  check('the session survives a reload in the same tab', (await page.locator('[data-testid="session"]').count()) === 1 && specRequests.length === 2 && Boolean(specRequests[1]));
  await page.click('[data-testid="sign-out"]');
  await page.waitForSelector('[data-testid="sign-in-gate"]');
  check('signing out returns to the gate', (await page.locator('.intro h1').count()) === 0);
  // Optional sign-in: the page works without it, and the token never goes to another origin.
  await page.goto(`${base}?spec=/roles-spec.json&login=${issuer}&client=docs`);
  await page.waitForSelector('.intro h1');
  check('an optional sign-in shows the public endpoints and a button', (await page.locator('.op-title').allTextContents()).map((t) => t.trim()).join(',') === 'Me' && (await page.locator('[data-testid="sign-in"]').count()) === 1 && specRequests.at(-1) === null);
  await page.unroute('**/roles-spec.json');
}

// The React and Vue components, in small applications served by the dev server.
for (const framework of ['react', 'vue']) {
  const host = await browser.newPage({ viewport: { width: 1400, height: 850 } });
  const hostErrors = [];
  host.on('pageerror', (e) => hostErrors.push(e.message));
  host.on('console', (m) => m.type() === 'error' && hostErrors.push(m.text()));
  await host.goto(`${new URL(base).origin}/examples/${framework}.html#/keep-me`);
  await host.waitForSelector('.docs .intro h1');
  const first = await host.evaluate(() => ({ roots: document.querySelectorAll('.kagger').length, embedded: document.querySelector('.kagger').classList.contains('is-embedded'), theme: document.querySelector('.kagger').dataset.theme, inside: document.querySelector('.docs').contains(document.querySelector('.kagger')) }));
  check(`${framework}: the component mounts Kagger once, embedded, inside its element`, first.roots === 1 && first.embedded && first.theme === 'light' && first.inside, JSON.stringify(first));
  await host.click('#toggle-theme');
  await host.waitForFunction(() => document.querySelector('.kagger')?.dataset.theme === 'dark');
  check(`${framework}: changing a prop updates Kagger in place`, (await host.locator('.kagger').count()) === 1);
  await host.click('.docs .sidebar [data-nav="op-createreservation"]');
  await host.waitForFunction(() => document.querySelector('#section').textContent === 'op-createreservation');
  check(`${framework}: events reach the application, and its address is left alone`, (await host.evaluate(() => location.hash)) === '#/keep-me');
  await host.click('#toggle-docs');
  await host.waitForFunction(() => !document.querySelector('.kagger'));
  await host.click('#toggle-docs');
  await host.waitForSelector('.docs .intro h1');
  check(`${framework}: it unmounts and mounts again cleanly`, (await host.locator('.kagger').count()) === 1 && hostErrors.length === 0, hostErrors.join(' | ').slice(0, 300));
  await host.close();
}

// Khmer interface.
check('the English page does not fetch the Khmer glyphs', (await page.locator('[data-kagger-khmer]').count()) === 0);
await page.goto(`${base}?lang=km`);
await page.waitForSelector('.intro h1');
const khmerFaces = await page.evaluate(async () => {
  await new Promise((done) => {
    const link = document.querySelector('[data-kagger-khmer]');
    if (!link || link.sheet) done();
    else link.addEventListener('load', done), link.addEventListener('error', done);
  });
  return (await document.fonts.load('600 16px "Khmer Digital"', 'ស')).length;
});
check('the Khmer page fetches the Khmer glyphs', (await page.locator('[data-kagger-khmer]').count()) === 1 && khmerFaces === 1, String(khmerFaces));
const km = await page.evaluate(() => ({
  lang: document.querySelector('.kagger').lang,
  search: document.querySelector('.search-trigger span').textContent,
  intro: document.querySelector('.nav-intro').textContent.trim(),
  tryIt: document.querySelector('[data-testid="try-listcampsites"]').textContent.trim(),
  block: document.querySelector('#op-listcampsites .block-title').textContent,
  endpoints: [...document.querySelectorAll('.intro-eyebrow .badge')].map((b) => b.textContent)[2],
}));
check('the interface can be shown in Khmer', km.lang === 'km' && km.search === 'ស្វែងរក' && km.intro === 'សេចក្តីផ្តើម' && km.tryIt === 'សាកល្បង' && km.block === 'ប៉ារ៉ាម៉ែត្រសំណួរ' && km.endpoints === 'ចំណុចបញ្ចប់ 12', JSON.stringify(km));
await page.click('[data-testid="try-listcampsites"]');
check('console buttons are translated too', (await page.textContent('[data-testid="send-listcampsites"]')) === 'ផ្ញើសំណើ');
await shot(page, '10-khmer');

// Streaming responses show each event as it arrives, and can be stopped.
await page.goto(`${base}?spec=/tests/fixtures/stream.yaml`);
await page.waitForSelector('.intro h1');
await page.click('[data-testid="try-watchavailability"]');
await page.click('[data-testid="send-watchavailability"]');
await page.waitForFunction(() => /"n":1/.test(document.querySelector('[data-testid="stream-watchavailability"]')?.closest('.code-card')?.textContent ?? ''));
const midway = await page.textContent('#op-watchavailability .code-card:last-child .code-body');
check('events appear while the stream is still open', midway.includes('"n":1') && !midway.includes('"n":4') && (await page.locator('[data-testid="stop-watchavailability"]').count()) === 1, midway.replace(/\s+/g, ' ').slice(0, 80));
await page.waitForSelector('[data-testid="live-watchavailability"]');
check('the finished stream holds every event', (await page.textContent('#op-watchavailability .code-card:last-child .code-body')).includes('"n":4'));
await page.fill('#watchavailability-query\\:count', '40');
await page.click('[data-testid="send-watchavailability"]');
await page.waitForSelector('[data-testid="stop-watchavailability"]');
await page.waitForTimeout(500);
await page.click('[data-testid="stop-watchavailability"]');
await page.waitForSelector('[data-testid="live-watchavailability"]');
const stopped = await page.textContent('#op-watchavailability .code-card:last-child .code-body');
check('stopping keeps what arrived so far', stopped.includes('"n":1') && !stopped.includes('"n":40'));

// An expired OAuth token is renewed before the next request.
await page.goto('about:blank');
await page.goto(`${base}?spec=/tests/fixtures/oidc.yaml`);
await page.waitForSelector('.intro h1');
await page.click('[data-testid="authorize"]');
await page.click('[data-testid="oauth-open-sso"]');
await page.waitForSelector('#oauth-sso-client');
await page.fill('#oauth-sso-client', 'short-lived');
await page.click('[data-testid="oauth-sso"]');
await page.waitForSelector('.oauth-status.is-done');
const expiring = await page.inputValue('#auth-sso');
await page.click('.dialog button[type="submit"]');
let refreshes = 0;
page.on('request', (r) => r.url().endsWith('/oauth/token') && (r.postData() ?? '').includes('grant_type=refresh_token') && refreshes++);
await page.waitForTimeout(1200);
await page.click('[data-testid="try-me"]');
await page.click('[data-testid="send-me"]');
await page.waitForSelector('[data-testid="live-me"]');
await page.click('[data-testid="copy-curl-me"]').catch(() => {});
const sentToken = isChrome ? /Bearer (oauth_\w+)/.exec(await clipboard())?.[1] : 'skipped';
check('an expired token is renewed before sending', refreshes === 1 && (await page.textContent('[data-testid="live-me"] .status')).startsWith('200') && sentToken !== expiring, `${refreshes} refresh call(s)`);

// GraphQL: introspect an endpoint, document its queries, and send one.
await page.goto(`${base}?graphql=/mock/v1/graphql`);
await page.waitForSelector('.intro h1');
check('a GraphQL endpoint is introspected and documented', (await page.locator('.nav-group-title').allTextContents()).join(',') === 'Queries,Mutations,Subscriptions,Schemas' && (await page.textContent('#op-query-campsites .op-path')) === 'campsites(region, limit)' && (await page.textContent('#op-query-campsites .op-endpoint .method')) === 'query' && (await page.locator('#op-subscription-availability .console').count()) === 0);
await page.click('[data-testid="try-query-campsite"]');
check('the console starts with a runnable query', (await page.inputValue('#query-campsite-body')).includes('query campsite($id: ID!)'));
await page.fill('#query-campsite-body', JSON.stringify({ query: 'query campsite($id: ID!) { campsite(id: $id) { id name region } }', variables: { id: 'cs_lakeshore' } }, null, 2));
await page.click('[data-testid="send-query-campsite"]');
await page.waitForSelector('[data-testid="live-query-campsite"]');
const gql = await page.textContent('#op-query-campsite .code-card:last-child .code-body');
check('a GraphQL query is sent to the endpoint and validated', gql.includes('"name": "Lakeshore"') && (await page.textContent('#op-query-campsite .validation')).includes('Matches'), gql.replace(/\s+/g, ' ').slice(0, 90));

// AsyncAPI: channels are documented with their message payloads.
await page.goto(`${base}?spec=/tests/fixtures/asyncapi2.yaml`);
await page.waitForSelector('.intro h1');
check('an AsyncAPI document renders its channels', (await page.textContent('.intro-eyebrow')).includes('AsyncAPI 2.6.0') && (await page.locator('.sidebar .method').allTextContents()).join(',') === 'pub,sub' && (await page.locator('.console').count()) === 0 && (await page.textContent('#op-onavailability .code-title')) === 'Example payload');

// Dark theme + narrow viewport.
await page.goto(`${base}?theme=dark`);
await page.waitForSelector('.intro h1');
await shot(page, '5-dark');
// The sidebar is fixed and the top bar is not: a page pulled past its top would part them.
const pull = () => page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY);
const pullWide = await pull();
await page.setViewportSize({ width: 390, height: 844 });
check('the page cannot be pulled past its top beside the sidebar, and still can on a phone', pullWide === 'none' && (await pull()) === 'auto', `${pullWide}`);
await page.goto(`${base}?theme=light#op-createreservation`);
await page.waitForSelector('.intro h1');
await page.waitForTimeout(300);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('no horizontal overflow on a phone', overflow <= 0, `${overflow}px`);
await shot(page, '6-mobile');

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(results.every(Boolean) ? 0 : 1);
