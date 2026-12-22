// Looks for layout problems at phone widths: anything wider than the screen, tap targets that are
// too small, and text too small to read. Usage: node scripts/mobile-audit.mjs [base URL] [--shots dir] [--lib dir]
// Expects `npm run dev` to be running, and the built files (`npm run build:lib`) for the embedded runs.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';

const base = process.argv[2]?.startsWith('http') ? process.argv[2] : 'http://localhost:5173/';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
// Four phones, then a tablet upright and on its side: the top bar's menu has to work on all of them.
const WIDTHS = [320, 375, 390, 414, 768, 1024];
let failed = 0;
const browser = await launch();

/** What is wrong with the page as it stands, measured in the page. */
const measure = () => {
  const width = document.documentElement.clientWidth;
  const visible = (el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
  };
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : ''}`;
  // Inside something that scrolls sideways on purpose (a code block, a table), being wide is fine.
  const scrollsSideways = (el) => {
    for (let at = el.parentElement; at && at !== document.body; at = at.parentElement) {
      const overflow = getComputedStyle(at).overflowX;
      if ((overflow === 'auto' || overflow === 'scroll' || overflow === 'hidden') && at.getBoundingClientRect().right <= width + 1) return true;
    }
    return false;
  };
  const wide = [];
  const small = [];
  const tiny = [];
  for (const el of document.querySelectorAll('.kagger *')) {
    if (!visible(el)) continue;
    const rect = el.getBoundingClientRect();
    if ((rect.right > width + 1 || rect.left < -1) && !scrollsSideways(el) && getComputedStyle(el).position !== 'fixed') wide.push(`${name(el)} (${Math.round(rect.left)}…${Math.round(rect.right)})`);
    if (el.matches('button, a[href], input:not([type="hidden"]), select, textarea, [role="tab"], [role="option"]') && rect.top >= 0 && rect.bottom <= innerHeight) {
      // WCAG 2.2 target size (minimum): 24 by 24 CSS pixels, unless it is a link inside a sentence.
      const inline = el.matches('a') && getComputedStyle(el).display === 'inline';
      if (!inline && (rect.width < 24 || rect.height < 24)) small.push(`${name(el)} ${Math.round(rect.width)}×${Math.round(rect.height)}`);
    }
    if (el.children.length === 0 && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 11) tiny.push(`${name(el)} ${getComputedStyle(el).fontSize}`);
  }
  return {
    pageWider: document.documentElement.scrollWidth > width + 1 ? `page is ${document.documentElement.scrollWidth}px wide on a ${width}px screen` : null,
    wide: [...new Set(wide)].slice(0, 8),
    small: [...new Set(small)].slice(0, 8),
    tiny: [...new Set(tiny)].slice(0, 6),
  };
};

const report = async (page, width, state) => {
  const found = await page.evaluate(measure);
  const problems = [found.pageWider, ...found.wide.map((w) => `wider than the screen: ${w}`), ...found.small.map((s) => `small tap target: ${s}`), ...found.tiny.map((t) => `tiny text: ${t}`)].filter(Boolean);
  if (problems.length) failed++;
  console.log(`${problems.length ? 'FAIL' : 'PASS'}  ${width}px  ${state}${problems.length ? `\n        ${problems.join('\n        ')}` : ''}`);
  if (shots) await page.screenshot({ path: `${shots}/${width}-${state.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png` });
};

for (const width of WIDTHS) {
  const page = await browser.newPage({ viewport: { width, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await page.goto(base);
  await page.waitForSelector('.intro h1');
  await report(page, width, 'introduction');

  // Nothing may simply disappear on a small screen: what leaves the bar must be in the menu.
  await page.click('[data-testid="more"]');
  await page.waitForTimeout(250);
  const inMenu = await page.evaluate(() => ({ environment: Boolean(document.querySelector('#kagger-more.is-open [data-testid="environment"]')?.offsetParent), history: Boolean(document.querySelector('#kagger-more.is-open [data-testid="history"]')?.offsetParent), theme: Boolean(document.querySelector('#kagger-more.is-open [aria-label^="Switch to"]')?.offsetParent) }));
  if (!inMenu.environment || !inMenu.history || !inMenu.theme) {
    failed++;
    console.log(`FAIL  ${width}px  more menu\n        missing from the menu: ${Object.entries(inMenu).filter(([, there]) => !there).map(([name]) => name).join(', ')}`);
  } else await report(page, width, 'more menu');
  await page.keyboard.press('Escape');

  if (width <= 860) {
    await page.click('[aria-controls="kagger-nav"]');
    await page.waitForTimeout(300);
    await report(page, width, 'navigation open');
  }
  await page.click(width <= 860 ? '.sidebar [data-nav="op-createreservation"]' : '.sidebar [data-nav="op-createreservation"]');
  await page.waitForTimeout(900);
  await report(page, width, 'an endpoint');

  await page.click('[data-testid="try-createreservation"]');
  await page.waitForSelector('[data-testid="send-createreservation"]');
  await page.locator('[data-testid="send-createreservation"]').scrollIntoViewIfNeeded();
  await report(page, width, 'console open');
  await page.click('[data-testid="send-createreservation"]');
  await page.waitForTimeout(1200);
  if (await page.locator('.overlay-confirm').count()) await page.keyboard.press('Escape');
  await report(page, width, 'console after sending');

  for (const [state, open] of [
    ['authorize dialog', '[data-testid="authorize"]'],
    ['search', '.search-trigger'],
  ]) {
    await page.evaluate(() => window.scrollTo(0, 0));
    if (!(await page.locator(open).first().isVisible())) {
      console.log(`FAIL  ${width}px  ${state}\n        its button is not reachable on this screen: ${open}`);
      failed++;
      continue;
    }
    await page.locator(open).first().click();
    await page.waitForTimeout(350);
    await report(page, width, state);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  await page.evaluate(() => document.querySelector('#schemas')?.scrollIntoView());
  await page.waitForTimeout(400);
  await report(page, width, 'schemas');
  await page.close();
}
// A spec as a code generator writes it: names with nowhere to break, long paths, long literals.
// (Found by the Khmer ASR project: one schema name made the whole page scroll sideways.)
const GENERATED = {
  openapi: '3.1.0',
  info: { title: 'Transcription_Service_Internal_Platform_API', version: '2026.12.22-rc.1+build.5d41402abc4b2a76', description: 'Signed with `ecdsa-p256-sha256,ecdsa-p384-sha384,ed25519,rsa-pss-sha512`. See https://example.gov.kh/a/very/long/address/without/any/space/in/it/whatsoever/for/the/whole/line.\n\n| Header | Meaning |\n| --- | --- |\n| `X-Organisation-Transcription-Request-Identifier` | A_value_that_never_breaks_anywhere_at_all |' },
  paths: {
    '/v1/organisations/{organisation_id}/transcription_jobs/{transcription_job_id}/subtitles': {
      post: {
        operationId: 'create_transcription_job_subtitles_v1_organisations__organisation_id__transcription_jobs__transcription_job_id__subtitles_post',
        summary: 'Create_Transcription_Job_Subtitles_For_Organisation',
        parameters: [
          { name: 'organisation_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'transcription_job_id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'include_word_level_timestamps_and_confidence', in: 'query', schema: { type: 'string', enum: ['word_level_timestamps_with_confidence_scores', 'segment_level_only'] } },
        ],
        requestBody: { content: { 'multipart/form-data': { schema: { $ref: '#/components/schemas/Body_create_transcription_job_subtitles_v1_organisations_post' } } } },
        responses: { 200: { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/TranscriptionJobSubtitlesResponseEnvelope_SubtitleTrack_' } } } }, 422: { description: 'no', content: { 'application/json': { schema: { $ref: '#/components/schemas/HTTPValidationError' } } } } },
      },
    },
  },
  components: { schemas: {
    Body_create_transcription_job_subtitles_v1_organisations_post: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' }, subtitle_output_format_and_encoding: { anyOf: [{ type: 'string' }, { type: 'integer' }, { type: 'null' }], default: 'application/x-subrip;charset=utf-8;line-endings=crlf' } } },
    TranscriptionJobSubtitlesResponseEnvelope_SubtitleTrack_: { type: 'object', properties: { tracks: { type: 'array', items: { $ref: '#/components/schemas/Body_create_transcription_job_subtitles_v1_organisations_post' } }, checksum_sha256_hex: { type: 'string', pattern: '^[0-9a-f]{64}$', example: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08' } } },
    HTTPValidationError: { type: 'object', properties: { detail: { type: 'array', items: { type: 'object', properties: { loc: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'integer' }] } }, msg: { type: 'string' } } } } } },
  } },
};
for (const width of [320, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  // By path, not by pattern: the page's own address ends with the same file name (?spec=…).
  await page.route((url) => url.pathname === '/generated-names.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(GENERATED) }));
  await page.goto(`${base}?spec=/generated-names.json`);
  await page.waitForSelector('.intro h1, .state-error');
  if (await page.locator('.state-error').count()) {
    failed++;
    console.log(`FAIL  ${width}px  generated names\n        the spec did not load: ${(await page.textContent('.state-error')).trim().slice(0, 200)}`);
    await page.close();
    continue;
  }
  await report(page, width, 'generated names: introduction');
  await page.evaluate(() => document.querySelector('.op')?.scrollIntoView());
  await page.waitForTimeout(500);
  await report(page, width, 'generated names: an endpoint');
  for (const expander of await page.locator('.op .expander').all()) await expander.click().catch(() => {});
  await page.evaluate(() => document.querySelector('#schemas')?.scrollIntoView());
  await page.waitForTimeout(400);
  for (const toggle of await page.locator('.schema-toggle[aria-expanded="false"]').all()) await toggle.click().catch(() => {});
  await page.waitForTimeout(300);
  await report(page, width, 'generated names: schemas, opened');
  await page.close();
}

// Inside someone else's page: the built script and stylesheet loaded with tags and mounted by hand,
// as an application does it, under its own header and padding and a policy that allows nothing
// inline. Once filling the page (Kagger scrolls the window) and once embedded (in a box of the host's).
// --lib <dir> audits another build of the files, for example a published version unpacked somewhere.
const lib = process.argv.includes('--lib') ? `${process.argv[process.argv.indexOf('--lib') + 1].replace(/\/+$/, '')}/` : fileURLToPath(new URL('../dist/lib/', import.meta.url));
if (!existsSync(`${lib}kagger.js`)) {
  failed++;
  console.log('FAIL  embedded runs\n        dist/lib/kagger.js is missing: run "npm run build:lib" first');
} else {
  const HOST = (embedded) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Host</title>
<link rel="stylesheet" href="/__host/host.css"><link rel="stylesheet" href="/__host/kagger/kagger.css"></head>
<body class="${embedded ? 'boxed' : 'flow'}"><header class="host-bar"><a href="/">Organisation console</a><nav><a href="#a">Dashboard</a><a href="#b">Keys</a><a href="#c">API reference</a></nav></header>
<main class="host-main"><div id="docs"></div></main><script src="/__host/kagger/kagger.js"></script><script src="/__host/mount.js"></script></body></html>`;
  const HOST_CSS = `body{margin:0;font:15px/1.5 system-ui}.host-bar{display:flex;gap:16px;align-items:center;padding:10px 16px;border-bottom:1px solid #ccc}.host-bar nav{display:flex;gap:12px}
.host-main{padding:0 12px}.boxed .host-main{padding:12px}.boxed #docs{height:560px;border:1px solid #ccc}`;
  for (const embedded of [false, true]) {
    for (const width of [320, 390]) {
      const where = embedded ? 'embedded in a box' : 'in a host page';
      const page = await browser.newPage({ viewport: { width, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.route((url) => url.pathname.startsWith('/__host/'), (route) => {
        const path = new URL(route.request().url()).pathname.slice('/__host/'.length);
        if (path === 'page.html') return route.fulfill({ contentType: 'text/html', headers: { 'Content-Security-Policy': "default-src 'self'; font-src 'self' data:; img-src 'self' data:" }, body: HOST(embedded) });
        if (path === 'host.css') return route.fulfill({ contentType: 'text/css', body: HOST_CSS });
        if (path === 'mount.js') return route.fulfill({ contentType: 'text/javascript', body: `window.Kagger.mount('#docs', ${JSON.stringify({ spec: GENERATED, title: 'Host API', tryIt: false, persist: false, languageSwitcher: true, navLabels: 'both', radius: 2, embedded })});` });
        if (/^kagger\/kagger(-khmer)?\.(js|css)$/.test(path)) return route.fulfill({ contentType: path.endsWith('.js') ? 'text/javascript' : 'text/css', body: readFileSync(lib + path.slice('kagger/'.length)) });
        return route.fulfill({ status: 404, body: 'not found' });
      });
      await page.goto(new URL('/__host/page.html', base).href);
      await page.waitForSelector('.kagger .intro h1');
      await report(page, width, `${where}: introduction`);
      await page.evaluate(() => document.querySelector('.kagger .op')?.scrollIntoView());
      await page.waitForTimeout(500);
      // The code-sample tabs may scroll inside their own box, and must not widen the page doing it.
      await page.evaluate(() => document.querySelectorAll('.kagger .tabs').forEach((tabs) => (tabs.scrollLeft = tabs.scrollWidth)));
      await report(page, width, `${where}: an endpoint, code tabs scrolled to the end`);
      await page.evaluate(() => document.querySelector('.kagger #schemas')?.scrollIntoView());
      await page.waitForTimeout(400);
      for (const toggle of await page.locator('.kagger .schema-toggle[aria-expanded="false"]').all()) await toggle.click().catch(() => {});
      await page.waitForTimeout(300);
      await report(page, width, `${where}: schemas, opened`);
      if (errors.length) {
        failed++;
        console.log(`FAIL  ${width}px  ${where}: errors on the page\n        ${errors.slice(0, 4).join('\n        ')}`);
      }
      await page.close();
    }
  }
}

await browser.close();
console.log(failed ? `\n${failed} screens have problems` : '\nNo layout problems at phone widths');
process.exit(failed ? 1 : 0);
