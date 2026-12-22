// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createServer } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { kaggerAssets } from '../wrappers/vite.mjs';

const lib = fileURLToPath(new URL('../dist/lib/', import.meta.url));
const built = existsSync(join(lib, 'SHA256SUMS'));
const dir = mkdtempSync(join(tmpdir(), 'kagger-vite-'));
writeFileSync(join(dir, 'index.html'), '<!doctype html><title>host</title><div id="docs"></div><script src="/kagger/kagger.js"></script>');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Needs the built files (npm run build:lib); skipped, not assumed to work, without them.
describe.skipIf(!built)('the Vite plugin for pages that load Kagger with a script tag', () => {
  it('serves the files from the package while developing', async () => {
    const server = await createServer({ root: dir, configFile: false, logLevel: 'silent', plugins: [kaggerAssets()], server: { port: 0, host: '127.0.0.1' } });
    await server.listen();
    try {
      const origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
      const script = await fetch(`${origin}/kagger/kagger.js?v=1`);
      expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
      expect(await script.text()).toBe(readFileSync(join(lib, 'kagger.js'), 'utf8'));
      expect((await fetch(`${origin}/kagger/kagger-khmer.css`)).headers.get('content-type')).toBe('text/css; charset=utf-8');
      // Only the named files: nothing else of the package, and no way out of the folder.
      for (const path of ['/kagger/kagger.mjs', '/kagger/SHA256SUMS', '/kagger/..%2F..%2Fpackage.json', '/kagger/kagger.linked.css']) {
        const res = await fetch(`${origin}${path}`);
        expect(res.headers.get('content-type') ?? '', path).not.toMatch(/javascript|css|json/);
      }
    } finally {
      await server.close();
    }
  });

  it('copies them into the build, under the path asked for', async () => {
    await build({ root: dir, configFile: false, logLevel: 'silent', plugins: [kaggerAssets({ path: 'static/docs', linked: true })], build: { outDir: 'out' } });
    for (const file of ['kagger.js', 'kagger.linked.css', 'kagger.svg', 'fonts/KhmerDigital-Regular.khmer.woff2', 'LICENSE']) expect(existsSync(join(dir, 'out/static/docs', file)), file).toBe(true);
    expect(existsSync(join(dir, 'out/static/docs/kagger.css'))).toBe(false);
  });
});
