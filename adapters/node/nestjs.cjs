'use strict';
/**
 * NestJS integration, shaped like SwaggerModule so switching is one line:
 *
 *   const document = SwaggerModule.createDocument(app, config);
 *   KaggerModule.setup('docs', app, document);
 *
 * It goes through Nest's HTTP adapter, so it works on both the Express and
 * the Fastify platform.
 */
const { renderHtml, readAsset, framingHeaders } = require('./index.cjs');

const ASSETS = {
  'kagger.js': 'text/javascript; charset=utf-8',
  'kagger.css': 'text/css; charset=utf-8',
  'kagger-khmer.css': 'text/css; charset=utf-8',
  'kagger.svg': 'image/svg+xml',
};

function setup(path, app, document, config = {}) {
  if (!app || typeof app.getHttpAdapter !== 'function') {
    throw new Error('Kagger: the second argument must be the Nest application (KaggerModule.setup(path, app, document)).');
  }
  if (document === undefined || document === null) {
    throw new Error('Kagger: pass the OpenAPI document, e.g. the result of SwaggerModule.createDocument().');
  }
  const { assetsUrl, pageTitle, allowFraming, ...options } = config;
  const http = app.getHttpAdapter();
  const base = `/${String(path).replace(/^\/+|\/+$/g, '')}`.replace(/\/$/, '');
  const reply = (res, type, body) => {
    http.setHeader(res, 'Content-Type', type);
    http.setHeader(res, 'X-Content-Type-Options', 'nosniff');
    http.reply(res, body, 200);
  };

  const page = (_req, res) => {
    // Only pages on the same origin may frame the docs, unless told otherwise.
    const existing = (name) => (typeof res.getHeader === 'function' ? res.getHeader(name) : undefined);
    for (const [name, value] of Object.entries(framingHeaders(allowFraming, existing))) http.setHeader(res, name, value);
    return reply(
      res,
      'text/html; charset=utf-8',
      renderHtml({
        assetsUrl: assetsUrl ?? (base || '/'),
        pageTitle: pageTitle ?? document?.info?.title,
        options: { ...options, url: `${base}/openapi.json` },
      }),
    );
  };
  http.get(base || '/', page);
  if (base) http.get(`${base}/`, page);

  http.get(`${base}/openapi.json`, (_req, res) => {
    const value = typeof document === 'function' ? document() : document;
    reply(res, 'application/json; charset=utf-8', typeof value === 'string' ? value : JSON.stringify(value));
  });

  if (assetsUrl === undefined) {
    for (const [name, type] of Object.entries(ASSETS)) {
      http.get(`${base}/${name}`, (_req, res) => {
        http.setHeader(res, 'Cache-Control', 'public, max-age=3600');
        // A string, not a Buffer: Nest's Express adapter would JSON-encode a Buffer.
        reply(res, type, readAsset(name).toString('utf8'));
      });
    }
  }
}

module.exports = { KaggerModule: { setup } };
