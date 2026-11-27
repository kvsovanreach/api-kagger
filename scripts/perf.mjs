// Measures how long a spec takes to become usable in the browser.
// Usage: node scripts/perf.mjs <pageUrl>
import { chromium } from 'playwright-core';

const url = process.argv[2];
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const started = Date.now();
await page.goto(url);
await page.waitForSelector('.intro h1', { timeout: 120000 });
const ready = Date.now() - started;
const stats = await page.evaluate(async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
  // Time a jump to the last endpoint, then a burst of scrolling.
  const links = document.querySelectorAll('.sidebar .nav-link');
  const t0 = performance.now();
  links[links.length - 1].click();
  await frame();
  await frame();
  const jump = performance.now() - t0;
  let worst = 0;
  let last = await frame();
  for (let i = 0; i < 40; i++) {
    window.scrollBy(0, -900);
    const now = await frame();
    worst = Math.max(worst, now - last);
    last = now;
  }
  return {
    domNodes: document.querySelectorAll('*').length,
    sections: document.querySelectorAll('.op').length,
    jumpMs: Math.round(jump),
    worstFrameMs: Math.round(worst),
    lastHash: location.hash,
  };
});
console.log(JSON.stringify({ readyMs: ready, ...stats }));
await browser.close();
