'use strict';
/**
 * Serves the Kagger API reference from a Node server. Works as Express or
 * Connect middleware and as a plain `http` request handler.
 */
const fs = require('node:fs');
const path = require('node:path');

const ASSET_DIR = path.join(__dirname, '..', '..', 'dist', 'lib');
const ASSET_TYPES = {
  '/kagger.js': 'text/javascript; charset=utf-8',
  '/kagger.css': 'text/css; charset=utf-8',
};
const assetCache = new Map();

function readAsset(name) {
  if (!assetCache.has(name)) {
    const file = path.join(ASSET_DIR, name);
    if (!fs.existsSync(file)) {
      throw new Error(`Kagger: ${file} is missing. Run "npm run build" in the api-kagger package first.`);
    }
    assetCache.set(name, fs.readFileSync(file));
  }
  return assetCache.get(name);
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** JSON that is safe to place inside a <script> element. */
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

/**
 * Builds the HTML page that loads Kagger and mounts it with `options`. Pass
 * `inline: { js, css }` to embed the bundle in the page instead of linking it.
 */
function renderHtml({ assetsUrl = '.', pageTitle = 'API reference', options = {}, inline } = {}) {
  const assets = escapeHtml(String(assetsUrl).replace(/\/+$/, ''));
  const css = inline
    ? `<style>${String(inline.css).replace(/<\/style/gi, '<\\/style')}</style>`
    : `<link rel="stylesheet" href="${assets}/kagger.css" />`;
  const js = inline
    ? `<script>${String(inline.js).replace(/<\/script/gi, '<\\/script')}</script>`
    : `<script src="${assets}/kagger.js"></script>`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(pageTitle)}</title>
    ${css}
  </head>
  <body>
    <div id="kagger"></div>
    ${js}
    <script>Kagger.mount('#kagger', ${scriptJson(options)});</script>
  </body>
</html>
`;
}

function send(req, res, status, type, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(req.method === 'HEAD' ? undefined : body);
}

/**
 * Creates the middleware.
 *
 *   app.use('/docs', kagger({ url: '/openapi.json' }));
 *   app.use('/docs', kagger({ spec: openapiDocument }));
 */
function kagger(config = {}) {
  const { spec, basePath, assetsUrl, pageTitle, ...options } = config;
  if (spec === undefined && !options.url && !(Array.isArray(options.specs) && options.specs.length)) {
    throw new Error('Kagger: pass `url` (where your OpenAPI document is served), `spec` (the document itself) or `specs` (several).');
  }

  return function kaggerMiddleware(req, res, next) {
    const pass = () => {
      if (typeof next === 'function') return next();
      send(req, res, 404, 'text/plain; charset=utf-8', 'Not found');
    };
    const fail = (err) => {
      if (typeof next === 'function') return next(err);
      send(req, res, 500, 'text/plain; charset=utf-8', err?.message ?? 'Internal error');
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return pass();

    // Express and Connect strip the mount path and expose it as `baseUrl`;
    // with plain `http`, `basePath` says where the docs live.
    const mounted = typeof req.baseUrl === 'string';
    const base = String(mounted ? req.baseUrl : (basePath ?? '')).replace(/\/+$/, '');
    let pathname = new URL(req.url, 'http://localhost').pathname;
    if (!mounted && base) {
      if (pathname !== base && !pathname.startsWith(`${base}/`)) return pass();
      pathname = pathname.slice(base.length);
    }
    pathname = pathname.replace(/\/+$/, '') || '/';

    try {
      if (pathname === '/') {
        const html = renderHtml({
          assetsUrl: assetsUrl ?? (base || '/'),
          pageTitle,
          options: spec === undefined ? options : { ...options, url: `${base}/openapi.json` },
        });
        return send(req, res, 200, 'text/html; charset=utf-8', html);
      }
      if (ASSET_TYPES[pathname] && assetsUrl === undefined) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return send(req, res, 200, ASSET_TYPES[pathname], readAsset(pathname.slice(1)));
      }
      if (pathname === '/openapi.json' && spec !== undefined) {
        // The spec may be a value, a function, or a function returning a promise.
        return Promise.resolve()
          .then(() => (typeof spec === 'function' ? spec(req) : spec))
          .then((document) => {
            const body = typeof document === 'string' ? document : JSON.stringify(document);
            send(req, res, 200, 'application/json; charset=utf-8', body);
          })
          .catch(fail);
      }
    } catch (err) {
      return fail(err);
    }
    return pass();
  };
}

module.exports = { kagger, renderHtml, readAsset };
