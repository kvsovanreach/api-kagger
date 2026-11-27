// Picks the browser for the browser tests: BROWSER=chrome (default), firefox or webkit.
// Chrome uses the installed Google Chrome; the other two use Playwright's own builds
// (`npx playwright-core install firefox webkit`).
import { chromium, firefox, webkit } from 'playwright-core';

export const engine = (process.env.BROWSER ?? 'chrome').toLowerCase();
export const isChrome = engine === 'chrome' || engine === 'chromium';

export function launch() {
  if (engine === 'firefox') return firefox.launch();
  if (engine === 'webkit' || engine === 'safari') return webkit.launch();
  return chromium.launch(engine === 'chromium' ? {} : { channel: 'chrome' });
}
