'use strict';
/**
 * Serves the Kagger API reference from a Node server. Works as Express or
 * Connect middleware and as a plain `http` request handler.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { filterSpec } = require('./filter-spec.cjs');
const { createTokenVerifier, TokenError } = require('./verify-token.cjs');

const ASSET_DIR = path.join(__dirname, '..', '..', 'dist', 'lib');
const FONT_FILE = /^\/fonts\/(KhmerDigital-[A-Za-z]+\.(latin|khmer)\.woff2)$/;
const ASSET_TYPES = {
  // The mark, used as the page's icon so browsers do not go looking for /favicon.ico.
  '/kagger.svg': 'image/svg+xml',
  // The stylesheet for strict Content-Security-Policies: its fonts are files, not data: URLs.
  '/kagger.linked.css': 'text/css; charset=utf-8',
  '/kagger.js': 'text/javascript; charset=utf-8',
  '/kagger.css': 'text/css; charset=utf-8',
  // The Khmer glyphs of the typeface; the page asks for it only when it shows Khmer text.
  '/kagger-khmer.css': 'text/css; charset=utf-8',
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

const variantCache = new Map();

/**
 * An asset ready to send: its bytes in the best encoding the client accepts,
 * and a validator so a repeat visit costs a 304 instead of a download. Each
 * variant is compressed once and kept.
 */
function assetVariant(name, acceptEncoding = '') {
  const accepts = (encoding) => new RegExp(`(^|,)\\s*${encoding}\\s*(;\\s*q=(?!0(\\.0+)?\\s*(,|$))[^,]*)?\\s*(,|$)`, 'i').test(String(acceptEncoding));
  const encoding = accepts('br') ? 'br' : accepts('gzip') ? 'gzip' : null;
  const key = `${name}:${encoding}`;
  if (!variantCache.has(key)) {
    const raw = readAsset(name);
    const body =
      encoding === 'br'
        ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
        : encoding === 'gzip'
          ? zlib.gzipSync(raw, { level: 9 })
          : raw;
    const etag = `"${crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 20)}${encoding ? `-${encoding}` : ''}"`;
    variantCache.set(key, { body, encoding, etag });
  }
  return variantCache.get(key);
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** JSON that is safe to place inside a <script> element. */
const scriptJson = (value) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

/**
 * Builds the HTML page that loads Kagger and mounts it with `options`. Pass
 * `inline: { js, css }` to embed the bundle in the page instead of linking it.
 */
function renderHtml({ assetsUrl = '.', pageTitle = 'API reference', options = {}, inline, fonts, favicon, inlineScript } = {}) {
  const assets = escapeHtml(String(assetsUrl).replace(/\/+$/, ''));
  const css = inline
    ? `<style>${String(inline.css).replace(/<\/style/gi, '<\\/style')}</style>`
    : `<link rel="stylesheet" href="${assets}/${fonts === 'linked' ? 'kagger.linked.css' : 'kagger.css'}" />`;
  const icon = favicon === false ? '' : `\n    <link rel="icon" href="${favicon ? escapeHtml(favicon) : `${assets}/kagger.svg`}" />`;
  const js = inline
    ? `<script>${String(inline.js).replace(/<\/script/gi, '<\\/script')}</script>`
    : `<script src="${assets}/kagger.js"></script>`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(pageTitle)}</title>${inline ? '' : icon}
    ${css}
  </head>
  <body>
    ${
      inlineScript
        ? // A static site with the whole spec in the page: a script holds it more compactly than an attribute.
          `<div id="kagger"></div>\n    ${js}\n    <script>Kagger.mount('#kagger', ${scriptJson(options)});</script>`
        : // The options ride on the element, so the page has no inline script for a Content-Security-Policy to refuse.
          `<div id="kagger" data-kagger="${escapeHtml(JSON.stringify(options))}"></div>\n    ${js}`
    }
  </body>
</html>
`;
}

/**
 * The headers that say who may show the page in a frame: by default, only pages on the same
 * origin. An application that already sets its own Content-Security-Policy (with helmet, say) is
 * left in charge: its header is never replaced.
 */
function framingHeaders(allowFraming, existing = () => undefined) {
  if (allowFraming === true) return {};
  const headers = {};
  if (!existing('Content-Security-Policy')) headers['Content-Security-Policy'] = `frame-ancestors 'self'${typeof allowFraming === 'string' ? ` ${allowFraming}` : ''}`;
  if (!allowFraming && !existing('X-Frame-Options')) headers['X-Frame-Options'] = 'SAMEORIGIN';
  return headers;
}

function send(req, res, status, type, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  // Never let a browser guess a different type for what is served here.
  res.setHeader('X-Content-Type-Options', 'nosniff');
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
  const { spec, basePath, assetsUrl, pageTitle, audience, fonts, favicon, verify, allowFraming, ...options } = config;
  // `verify` checks the visitor's token before the document is served. With `login` in the
  // options it needs nothing more: the page signs visitors in, and this checks what they got.
  let verifier = null;
  if (verify) {
    if (spec === undefined) throw new Error('Kagger: `verify` protects the document Kagger serves, so it needs `spec`.');
    const settings = verify === true ? {} : verify;
    const issuer = settings.issuer ?? options.login?.issuer;
    if (!issuer) throw new Error('Kagger: `verify` needs an issuer: pass `verify: { issuer }`, or set `login`.');
    // Without an audience, any token the provider issued would pass, including one meant for
    // another application. So the page's own client is the audience unless told otherwise.
    const audience = 'audience' in settings ? (settings.audience ?? undefined) : options.login?.clientId;
    verifier = createTokenVerifier({ clientId: options.login?.clientId, ...settings, audience, issuer });
  }
  if (audience !== undefined && spec === undefined) {
    throw new Error('Kagger: `audience` filters the document Kagger serves, so it needs `spec`. With `url`, filter the document where it is served (see filterSpec).');
  }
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
      // The details stay on the server; a visitor has no use for a stack or a file path.
      console.error('Kagger:', err);
      send(req, res, 500, 'text/plain; charset=utf-8', 'The API reference could not be served. See the server log.');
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
          fonts,
          favicon,
          options: spec === undefined ? options : { ...options, url: `${base}/openapi.json` },
        });
        // The console sends requests with the visitor's credentials, so another site must not be
        // able to put this page in a frame and steer clicks onto it.
        for (const [name, value] of Object.entries(framingHeaders(allowFraming, (header) => res.getHeader(header)))) res.setHeader(name, value);
        return send(req, res, 200, 'text/html; charset=utf-8', html);
      }
      const font = assetsUrl === undefined ? FONT_FILE.exec(pathname) : null;
      if (font) {
        // Already compressed, and named by content that never changes for a version.
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return send(req, res, 200, 'font/woff2', readAsset(`fonts/${font[1]}`));
      }
      if (ASSET_TYPES[pathname] && assetsUrl === undefined) {
        const asset = assetVariant(pathname.slice(1), req.headers['accept-encoding']);
        // Revalidated on every visit, so an upgrade shows at once and an unchanged bundle costs a 304.
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        res.setHeader('ETag', asset.etag);
        res.setHeader('Vary', 'Accept-Encoding');
        if (String(req.headers['if-none-match'] ?? '').split(/\s*,\s*/).includes(asset.etag)) {
          res.statusCode = 304;
          return res.end();
        }
        if (asset.encoding) res.setHeader('Content-Encoding', asset.encoding);
        return send(req, res, 200, ASSET_TYPES[pathname], asset.body);
      }
      if (pathname === '/openapi.json' && spec !== undefined) {
        // The spec may be a value, a function, or a function returning a promise.
        return Promise.resolve()
          .then(async () => {
            if (!verifier) return;
            // Who is asking, proven: available to `spec` and `audience` as req.kagger.
            req.kagger = await verifier(req.headers.authorization);
          })
          .then(() => Promise.all([typeof spec === 'function' ? spec(req) : spec, typeof audience === 'function' ? audience(req) : (audience ?? (verifier ? { roles: req.kagger.roles } : undefined))]))
          .then(([loaded, access]) => {
            let document = loaded;
            if (access) {
              // What this visitor may not see is removed here, not merely hidden by the page.
              if (typeof document === 'string') {
                try {
                  document = JSON.parse(document);
                } catch {
                  throw new Error('`audience` needs the spec as an object or as JSON text; parse YAML before passing it.');
                }
              }
              document = filterSpec(document, access);
              // Different visitors get different documents: never let a shared cache mix them up.
              res.setHeader('Cache-Control', 'private, no-store');
            }
            const body = typeof document === 'string' ? document : JSON.stringify(document);
            send(req, res, 200, 'application/json; charset=utf-8', body);
          })
          .catch((err) => {
            if (!(err instanceof TokenError)) return fail(err);
            res.setHeader('Cache-Control', 'no-store');
            if (err.status === 401) res.setHeader('WWW-Authenticate', `Bearer error="invalid_token", error_description="${err.message.replace(/["\\]/g, '')}"`);
            send(req, res, err.status, 'application/json; charset=utf-8', JSON.stringify({ error: err.message }));
          });
      }
    } catch (err) {
      return fail(err);
    }
    return pass();
  };
}

module.exports = { kagger, renderHtml, readAsset, assetVariant, filterSpec, createTokenVerifier, TokenError, framingHeaders };
