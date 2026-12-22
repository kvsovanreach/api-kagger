// A Vite plugin for applications that load Kagger with a <script> tag on a page of their own:
// serves the built files from the package while developing and copies them into the build, so
// none of it has to be kept in the application's repository.
import { resolve } from 'node:path';
import { CONTENT_TYPES, copyAssets, readAssets } from '../shared/assets.mjs';

export function kaggerAssets({ path = '/kagger', linked = false } = {}) {
  const mount = `/${String(path).replace(/^\/+|\/+$/g, '')}`;
  let outDir = 'dist';
  let base = '/';
  return {
    name: 'kagger-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      base = config.base ?? '/';
    },
    configureServer(server) {
      const prefix = `${base.replace(/\/+$/, '')}${mount}/`;
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split(/[?#]/)[0];
        if (!url.startsWith(prefix)) return next();
        let found;
        try {
          // Read on each request: a reinstall of the package shows without restarting the server.
          found = readAssets({ linked }).find((asset) => asset.name === decodeURIComponent(url.slice(prefix.length)));
        } catch (err) {
          return next(err);
        }
        if (!found) return next();
        res.setHeader('Content-Type', CONTENT_TYPES[found.name.split('.').pop()] ?? 'application/octet-stream');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(found.bytes);
      });
    },
    closeBundle() {
      copyAssets(resolve(outDir, `.${mount}`), { linked });
    },
  };
}

export default kaggerAssets;
