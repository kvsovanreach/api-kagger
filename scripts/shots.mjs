// Captures the main screens in both themes for a visual check.
// Usage: start `npm run dev`, then `node scripts/shots.mjs [outDir] [baseUrl]`.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? '/tmp/kagger-shots';
const base = process.argv[3] ?? 'http://localhost:5173/';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
for (const theme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}?theme=${theme}`);
  await page.waitForSelector('.intro h1');
  await page.screenshot({ path: `${out}/v-${theme}-top.png` });
  await page.click('[data-testid="authorize"]');
  await page.fill('#auth-bearerAuth', 'demo-token');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/v-${theme}-auth.png` });
  await page.click('.dialog button[type="submit"]');
  await page.click('[data-testid="try-uploadcampsitephoto"]');
  await page.evaluate(() => document.getElementById('op-uploadcampsitephoto').scrollIntoView());
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/v-${theme}-form.png` });
  await page.click('[data-testid="try-createreservation"]');
  await page.click('[data-testid="send-createreservation"]');
  await page.waitForSelector('[data-testid="live-createreservation"]');
  await page.evaluate(() => document.getElementById('op-createreservation').scrollIntoView());
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/v-${theme}-console.png` });
  await page.close();
}
await browser.close();
