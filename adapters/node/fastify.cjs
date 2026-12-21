'use strict';
/**
 * Fastify plugin:
 *
 *   await app.register(require('api-kagger/fastify'), { routePrefix: '/docs', url: '/openapi.json' });
 *
 * With @fastify/swagger, hand it the generated document:
 *
 *   await app.register(kagger, { routePrefix: '/docs', spec: () => app.swagger() });
 */
const { renderHtml, readAsset, assetVariant, framingHeaders } = require('./index.cjs');

const ASSETS = {
  'kagger.js': 'text/javascript; charset=utf-8',
  'kagger.css': 'text/css; charset=utf-8',
  'kagger-khmer.css': 'text/css; charset=utf-8',
  'kagger.linked.css': 'text/css; charset=utf-8',
  'kagger.svg': 'image/svg+xml',
};

function kaggerFastify(fastify, config, done) {
  const { routePrefix = '/docs', spec, assetsUrl, pageTitle, fonts, favicon, allowFraming, ...options } = config;
  if (spec === undefined && !options.url && !(Array.isArray(options.specs) && options.specs.length)) {
    return done(new Error('Kagger: pass `url`, `spec` or `specs` to the plugin.'));
  }
  const base = `/${String(routePrefix).replace(/^\/+|\/+$/g, '')}`.replace(/\/$/, '');
  // The plugin may itself be registered under a prefix; links must include it.
  const mount = `${fastify.prefix ?? ''}${base}`;

  const page = (_request, reply) =>
    reply.headers(framingHeaders(allowFraming, (name) => reply.getHeader(name))).header('X-Content-Type-Options', 'nosniff').type('text/html; charset=utf-8').send(
      renderHtml({
        assetsUrl: assetsUrl ?? (mount || '/'),
        pageTitle,
        fonts,
        favicon,
        options: spec === undefined ? options : { ...options, url: `${mount}/openapi.json` },
      }),
    );
  fastify.get(base || '/', page);
  if (base) fastify.get(`${base}/`, page);

  if (spec !== undefined) {
    fastify.get(`${base}/openapi.json`, async (request, reply) => {
      const document = typeof spec === 'function' ? await spec(request) : spec;
      return reply.type('application/json; charset=utf-8').send(typeof document === 'string' ? document : JSON.stringify(document));
    });
  }
  if (assetsUrl === undefined) {
    fastify.get(`${base}/fonts/:file`, (request, reply) => {
      if (!/^KhmerDigital-[A-Za-z]+\.(latin|khmer)\.woff2$/.test(request.params.file)) return reply.code(404).send();
      return reply.header('Cache-Control', 'public, max-age=86400').header('X-Content-Type-Options', 'nosniff').type('font/woff2').send(readAsset(`fonts/${request.params.file}`));
    });
    for (const [name, type] of Object.entries(ASSETS)) {
      fastify.get(`${base}/${name}`, (request, reply) => {
        // Compressed once and kept; an unchanged bundle is answered with a 304.
        const asset = assetVariant(name, request.headers['accept-encoding']);
        reply.header('Cache-Control', 'public, max-age=0, must-revalidate').header('ETag', asset.etag).header('Vary', 'Accept-Encoding').header('X-Content-Type-Options', 'nosniff');
        if (String(request.headers['if-none-match'] ?? '').split(/\s*,\s*/).includes(asset.etag)) return reply.code(304).send();
        if (asset.encoding) reply.header('Content-Encoding', asset.encoding);
        return reply.type(type).send(asset.body);
      });
    }
  }
  done();
}

module.exports = kaggerFastify;
module.exports.default = kaggerFastify;
module.exports.kaggerFastify = kaggerFastify;
