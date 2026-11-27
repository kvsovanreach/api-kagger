// Accessibility audit: runs axe-core against the main screens and dialogs in
// both themes, then checks keyboard behaviour that axe cannot see.
// Usage: start `npm run dev`, then `npm run a11y [baseUrl]`. Needs Chrome.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const base = process.argv[2] ?? 'http://localhost:5173/';
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
let failed = false;
const check = (name, ok, detail = '') => {
  if (!ok) failed = true;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch({ channel: 'chrome' });

async function audit(page, label) {
  // Let entrance animations finish: a half-faded dialog reads as low contrast.
  await page.waitForTimeout(350);
  await page.evaluate(axeSource);
  const { violations } = await page.evaluate(() =>
    window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }),
  );
  check(`axe: ${label}`, violations.length === 0, `${violations.length} rule(s) violated`);
  for (const v of violations) {
    console.log(`      ${v.id} [${v.impact}] ${v.help}`);
    for (const node of v.nodes.slice(0, 4)) {
      const summary = (node.any[0]?.message ?? node.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 150);
      console.log(`        ${node.target.join(' ')}  —  ${summary}`);
    }
    if (v.nodes.length > 4) console.log(`        …and ${v.nodes.length - 4} more`);
  }
}

for (const theme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}?theme=${theme}`);
  await page.waitForSelector('.intro h1');
  await audit(page, `${theme}: reference`);

  // Console open, with a live response, a validation notice and an expanded schema.
  await page.click('[data-testid="try-getcampsite"]');
  await page.click('[data-testid="send-getcampsite"]');
  await page.waitForSelector('[data-testid="live-getcampsite"]');
  await page.click('[data-testid="try-uploadcampsitephoto"]');
  await page.click('[data-testid="send-uploadcampsitephoto"]');
  await page.locator('#op-createreservation .expander').first().click();
  await page.locator('#op-createreservation .response-head', { hasText: 'reservationConfirmed' }).click();
  await audit(page, `${theme}: console, response and expanded schemas`);

  await page.click('[data-testid="try-listreservations"]');
  await page.click('#op-listreservations .date-trigger >> nth=1');
  await audit(page, `${theme}: date picker`);
  await page.keyboard.press('Escape');

  await page.click('[data-testid="authorize"]');
  await page.click('[data-testid="oauth-open-oauth"]');
  await audit(page, `${theme}: Authorize dialog`);
  // Dialogs scroll when they must, but never show a scrollbar.
  const bar = await page.evaluate(() => {
    const body = document.querySelector('.dialog-body');
    return { width: body.offsetWidth - body.clientWidth, scrolls: body.scrollHeight > body.clientHeight, style: getComputedStyle(body).scrollbarWidth };
  });
  check(`${theme}: dialogs show no vertical scrollbar`, bar.width === 0 && bar.style === 'none', JSON.stringify(bar));
  await page.keyboard.press('Escape');

  await page.keyboard.press('ControlOrMeta+k');
  await page.fill('.palette input', 'purchase');
  await audit(page, `${theme}: search`);
  await page.keyboard.press('Escape');

  await page.click('[data-testid="history"]');
  await audit(page, `${theme}: history dialog`);
  await page.locator('.dialog button', { hasText: 'Clear history' }).click();
  await audit(page, `${theme}: confirmation prompt`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await page.click('[data-testid="environment"]');
  await audit(page, `${theme}: open select menu`);
  await page.click('.select-menu [data-value="__manage"]');
  await page.click('[data-testid="env-add"]');
  await audit(page, `${theme}: environments dialog`);
  await page.keyboard.press('Escape');
  await page.close();
}

// Phone layout, with the navigation drawer closed and open.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${base}?theme=light`);
  await page.waitForSelector('.intro h1');
  await audit(page, 'phone: reference');
  await page.click('.nav-toggle');
  await audit(page, 'phone: navigation open');
  await page.close();
}

// Keyboard behaviour.
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(base);
  await page.waitForSelector('.intro h1');
  const focused = () => page.evaluate(() => {
    const el = document.activeElement;
    return el ? `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''}|${(el.textContent ?? '').trim().slice(0, 30)}` : '';
  });

  await page.keyboard.press('Tab');
  check('keyboard: the first Tab stop is a skip link', (await focused()).includes('Skip to content'), await focused());
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  check('keyboard: the skip link moves focus into the content', await page.evaluate(() => Boolean(document.activeElement?.closest('main'))), await focused());

  // Dialogs trap focus and give it back.
  await page.focus('[data-testid="authorize"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.dialog');
  check('keyboard: opening a dialog moves focus into it', await page.evaluate(() => Boolean(document.activeElement?.closest('.dialog'))), await focused());
  let escaped = false;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    if (!(await page.evaluate(() => Boolean(document.activeElement?.closest('.dialog'))))) escaped = true;
  }
  check('keyboard: Tab stays inside the dialog', !escaped);
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+Tab');
  check('keyboard: Shift+Tab stays inside the dialog', await page.evaluate(() => Boolean(document.activeElement?.closest('.dialog'))));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check('keyboard: closing a dialog returns focus to its trigger', (await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))) === 'authorize', await focused());

  // A prompt over a dialog takes over the focus trap, then hands it back.
  await page.click('[data-testid="try-getcampsite"]');
  await page.click('[data-testid="send-getcampsite"]');
  await page.waitForSelector('[data-testid="live-getcampsite"]');
  await page.click('[data-testid="history"]');
  await page.locator('.dialog button', { hasText: 'Clear history' }).click();
  await page.waitForSelector('.confirm');
  let leaked = false;
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    if (!(await page.evaluate(() => Boolean(document.activeElement?.closest('.confirm'))))) leaked = true;
  }
  check('keyboard: Tab stays inside a prompt opened over a dialog', !leaked);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check('keyboard: cancelling the prompt returns focus to the dialog', await page.evaluate(() => Boolean(document.activeElement?.closest('.dialog'))), await focused());
  await page.keyboard.press('Escape');

  // Search is a combobox that announces the highlighted result.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('reservation');
  await page.keyboard.press('ArrowDown');
  const combo = await page.evaluate(() => {
    const input = document.querySelector('.palette input');
    const active = document.getElementById(input.getAttribute('aria-activedescendant') ?? '');
    return { role: input.getAttribute('role'), expanded: input.getAttribute('aria-expanded'), active: active?.getAttribute('aria-selected'), focus: document.activeElement === input };
  });
  check('keyboard: search exposes the highlighted result to assistive tech', combo.role === 'combobox' && combo.expanded === 'true' && combo.active === 'true' && combo.focus, JSON.stringify(combo));
  await page.keyboard.press('Enter');
  check('keyboard: Enter in search goes to the result', /^#(op|schema)-/.test(await page.evaluate(() => location.hash)), await page.evaluate(() => location.hash));

  // Tabs follow the arrow keys.
  await page.focus('#op-listcampsites [aria-label="Language"] [aria-selected="true"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(150);
  check('keyboard: arrow keys move between tabs', (await page.evaluate(() => document.activeElement?.textContent)) === 'JavaScript' && (await page.evaluate(() => document.activeElement?.getAttribute('aria-selected'))) === 'true');
  check('keyboard: only the selected tab is a Tab stop', (await page.locator('#op-listcampsites [aria-label="Language"] [role="tab"][tabindex="0"]').count()) === 1);
  await page.keyboard.press('Home');
  await page.close();
}

// The closed navigation drawer on a phone must not hold hidden Tab stops.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(base);
  await page.waitForSelector('.intro h1');
  const reachable = () => page.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).visibility !== 'hidden');
  check('phone: the closed navigation is hidden from keyboard and screen readers', !(await reachable()));
  await page.click('.nav-toggle');
  await page.waitForTimeout(300);
  check('phone: the open navigation is reachable', await reachable());
  check('phone: the menu button reports its state', (await page.getAttribute('.nav-toggle', 'aria-expanded')) === 'true');
  await page.close();
}

await browser.close();
process.exit(failed ? 1 : 0);
