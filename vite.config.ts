import { containerQueries } from './scripts/vite-container-queries.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// A tiny in-memory mock of the bundled sample API, served by the dev server
// under /mock/v1 so "Try it" works out of the box. Not part of the built app.
function sampleApiMock() {
  const campsites = [
    { id: 'cs_pine_ridge', name: 'Pine Ridge', region: 'north', kind: 'tent', capacity: 4, price_per_night: 28.5, amenities: ['water', 'fire_ring'], open: true },
    { id: 'cs_lakeshore', name: 'Lakeshore', region: 'east', kind: 'rv', capacity: 6, price_per_night: 54, amenities: ['water', 'power', 'showers'], open: true },
    { id: 'cs_summit', name: 'Summit Hut', region: 'north', kind: 'cabin', capacity: 2, price_per_night: 96, amenities: ['power', 'stove'], open: false },
  ];
  const reservations: any[] = [
    { id: 'rs_1001', campsite_id: 'cs_pine_ridge', check_in: '2026-07-03', check_out: '2026-07-06', guests: 3, status: 'confirmed', total: 85.5, created_at: '2026-05-12T10:24:00Z' },
  ];
  const guest = { id: 'gs_42', name: 'Robin Vale', email: 'robin@example.com', member_since: '2024-03-18' };

  const send = (res: any, status: number, body?: unknown) => {
    res.statusCode = status;
    if (body === undefined) return res.end();
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body, null, 2));
  };
  const fail = (res: any, status: number, code: string, message: string) =>
    send(res, status, { error: { code, message } });
  const oauthCodes = new Map<string, { challenge: string | null; redirectUri: string | null }>();
  const oauthRefresh = new Set<string>();
  const oauthDevices = new Map<string, { polls: number }>();
  // A small generated PNG (a sky-to-forest gradient), standing in for a campsite photo.
  const PHOTO = (() => {
    const width = 240;
    const height = 135;
    const rows: Buffer[] = [];
    for (let y = 0; y < height; y++) {
      const row = Buffer.alloc(1 + width * 3); // leading 0 = no filter
      const t = y / (height - 1);
      for (let x = 0; x < width; x++) {
        const ridge = y > height * (0.55 + 0.12 * Math.sin(x / 23) + 0.05 * Math.sin(x / 7));
        const [r, g, b] = ridge ? [24 + 30 * t, 84 + 40 * t, 60] : [120 + 110 * t, 170 + 60 * t, 235];
        row.set([r, g, b], 1 + x * 3);
      }
      rows.push(row);
    }
    const crcTable = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const crc32 = (data: Buffer) => {
      let c = 0xffffffff;
      for (const byte of data) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer) => {
      const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
      const out = Buffer.alloc(body.length + 8);
      out.writeUInt32BE(data.length, 0);
      body.copy(out, 4);
      out.writeUInt32BE(crc32(body), body.length + 4);
      return out;
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.concat(rows))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  })();
  const readBuffer = (req: any) =>
    new Promise<Buffer>((resolve) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => resolve(Buffer.concat(chunks)));
    });
  const readRaw = (req: any) =>
    new Promise<string>((resolve) => {
      let raw = '';
      req.on('data', (c: any) => (raw += c));
      req.on('end', () => resolve(raw));
    });
  const readJson = (req: any) =>
    new Promise<any>((resolve) => {
      let raw = '';
      req.on('data', (c: any) => (raw += c));
      req.on('end', () => {
        try {
          resolve(raw ? JSON.parse(raw) : {});
        } catch {
          resolve(null);
        }
      });
    });

  return {
    name: 'kagger-sample-api-mock',
    configureServer(server: any) {
      server.middlewares.use('/mock/v1', async (req: any, res: any) => {
        const url = new URL(req.url, 'http://localhost');
        const parts = url.pathname.split('/').filter(Boolean);
        const [resource, id] = parts;
        const method = req.method as string;
        const bearer = /^Bearer \S+/.test(req.headers['authorization'] ?? '');
        const apiKey = Boolean(req.headers['x-api-key']);

        if (resource === 'campsites' && parts[2] === 'photo') {
          if (!campsites.some((c) => c.id === id)) return fail(res, 404, 'not_found', `No campsite with id "${id}".`);
          if (method === 'GET') {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'image/png');
            return res.end(PHOTO);
          }
          if (method === 'POST') {
            if (!bearer) return fail(res, 401, 'unauthorized', 'Send a bearer token in the Authorization header.');
            // Enough multipart parsing to report back what arrived.
            const raw = await readBuffer(req);
            const text = raw.toString('latin1');
            const file = /name="photo"; filename="([^"]*)"\r\nContent-Type: ([^\r]*)\r\n\r\n([\s\S]*?)\r\n--/.exec(text);
            if (!file) return fail(res, 422, 'invalid_request', 'The "photo" file is required.');
            const field = (name: string) => new RegExp(`name="${name}"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`).exec(text)?.[1];
            return send(res, 201, { filename: file[1], content_type: file[2], bytes: file[3].length, caption: field('caption') ?? null, season: field('season') ?? null });
          }
          return fail(res, 405, 'method_not_allowed', 'Unsupported method.');
        }

        if (resource === 'reservations' && parts[2] === 'receipt' && method === 'GET') {
          if (!bearer) return fail(res, 401, 'unauthorized', 'Send a bearer token in the Authorization header.');
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', `attachment; filename="receipt-${id}.pdf"`);
          return res.end(Buffer.from(`%PDF-1.4\n% Trailhead receipt for ${id}\n%%EOF\n`));
        }

        if (resource === 'campsites') {
          if (method !== 'GET') return fail(res, 405, 'method_not_allowed', 'Campsites are read-only.');
          if (!id) {
            const region = url.searchParams.get('region');
            const kind = url.searchParams.get('kind');
            const limit = Number(url.searchParams.get('limit') ?? 20);
            const data = campsites
              .filter((c) => (!region || c.region === region) && (!kind || c.kind === kind))
              .slice(0, limit);
            return send(res, 200, { data, next_cursor: null });
          }
          const found = campsites.find((c) => c.id === id);
          return found ? send(res, 200, found) : fail(res, 404, 'not_found', `No campsite with id "${id}".`);
        }

        if (resource === 'reservations') {
          if (!bearer) return fail(res, 401, 'unauthorized', 'Send a bearer token in the Authorization header.');
          if (!id) {
            if (method === 'GET') return send(res, 200, { data: reservations, next_cursor: null });
            if (method === 'POST') {
              const body = await readJson(req);
              if (!body || !body.campsite_id) return fail(res, 422, 'invalid_request', 'campsite_id is required.');
              const created = {
                id: `rs_${1001 + reservations.length}`,
                status: 'pending',
                total: 0,
                created_at: new Date().toISOString(),
                ...body,
              };
              reservations.push(created);
              return send(res, 201, created);
            }
            return fail(res, 405, 'method_not_allowed', 'Unsupported method.');
          }
          const index = reservations.findIndex((r) => r.id === id);
          if (index < 0) return fail(res, 404, 'not_found', `No reservation with id "${id}".`);
          if (method === 'GET') return send(res, 200, reservations[index]);
          if (method === 'PATCH') {
            const body = await readJson(req);
            reservations[index] = { ...reservations[index], ...(body ?? {}) };
            return send(res, 200, reservations[index]);
          }
          if (method === 'DELETE') {
            reservations.splice(index, 1);
            return send(res, 204);
          }
          return fail(res, 405, 'method_not_allowed', 'Unsupported method.');
        }

        // A pretend OAuth 2 provider: approves everyone, but checks PKCE and client auth for real.
        if (resource === 'oauth' && id === 'authorize' && method === 'GET') {
          const q = url.searchParams;
          const redirect = new URL(q.get('redirect_uri') ?? '/', 'http://localhost');
          if (!q.get('client_id')) return fail(res, 400, 'invalid_request', 'client_id is required.');
          if (q.get('response_type') === 'token') {
            redirect.hash = new URLSearchParams({ access_token: `oauth_${randomBytes(6).toString('hex')}`, token_type: 'Bearer', expires_in: '3600', state: q.get('state') ?? '' }).toString();
          } else {
            const code = randomBytes(8).toString('hex');
            oauthCodes.set(code, { challenge: q.get('code_challenge'), redirectUri: q.get('redirect_uri') });
            redirect.searchParams.set('code', code);
            redirect.searchParams.set('state', q.get('state') ?? '');
          }
          res.statusCode = 302;
          res.setHeader('Location', redirect.pathname + redirect.search + redirect.hash);
          return res.end();
        }
        if (resource === 'oauth' && id === 'device' && method === 'POST') {
          const form = new URLSearchParams(await readRaw(req));
          if (!form.get('client_id')) return send(res, 400, { error: 'invalid_request', error_description: 'client_id is required' });
          const deviceCode = randomBytes(12).toString('hex');
          oauthDevices.set(deviceCode, { polls: 0 });
          return send(res, 200, { device_code: deviceCode, user_code: 'WDJB-MJHT', verification_uri: 'https://trailhead.example/activate', interval: 1, expires_in: 300 });
        }
        if (resource === 'oauth' && id === 'token' && method === 'POST') {
          const form = new URLSearchParams(await readRaw(req));
          const basic = /^Basic (.+)$/.exec(req.headers['authorization'] ?? '');
          const [basicId, basicSecret] = basic ? Buffer.from(basic[1], 'base64').toString().split(':') : [];
          const clientId = basicId ?? form.get('client_id');
          const oauthError = (code: string, description: string) => send(res, 400, { error: code, error_description: description });
          if (!clientId) return oauthError('invalid_client', 'No client credentials were sent');
          const grant = form.get('grant_type');
          if (grant === 'authorization_code') {
            const issued = oauthCodes.get(form.get('code') ?? '');
            oauthCodes.delete(form.get('code') ?? '');
            if (!issued) return oauthError('invalid_grant', 'Unknown or already used code');
            if (issued.redirectUri !== form.get('redirect_uri')) return oauthError('invalid_grant', 'redirect_uri does not match');
            if (issued.challenge) {
              const expected = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
              if (expected !== issued.challenge) return oauthError('invalid_grant', 'PKCE verification failed');
            }
          } else if (grant === 'refresh_token') {
            if (!oauthRefresh.has(form.get('refresh_token') ?? '')) return oauthError('invalid_grant', 'Unknown refresh token');
          } else if (grant === 'urn:ietf:params:oauth:grant-type:device_code') {
            const device = oauthDevices.get(form.get('device_code') ?? '');
            if (!device) return oauthError('invalid_grant', 'Unknown device code');
            // Approved on the second poll, as if someone entered the code meanwhile.
            if (++device.polls < 2) return oauthError('authorization_pending', 'The code has not been approved yet');
            oauthDevices.delete(form.get('device_code') ?? '');
          } else if (grant === 'client_credentials') {
            if (!basicSecret) return oauthError('invalid_client', 'A client secret is required for this grant');
          } else if (grant === 'password') {
            if (!form.get('username') || !form.get('password')) return oauthError('invalid_grant', 'Wrong username or password');
          } else {
            return oauthError('unsupported_grant_type', `Unsupported grant type ${grant}`);
          }
          const refresh = `refresh_${randomBytes(6).toString('hex')}`;
          oauthRefresh.add(refresh);
          // A client called "short-lived" gets tokens that expire at once, to try automatic renewal.
          const lifetime = clientId === 'short-lived' ? 1 : 3600;
          // An unsigned ID token, enough for the page to greet the visitor and read their roles.
          const claims = Buffer.from(JSON.stringify({ sub: 'u_1', preferred_username: 'ada', realm_access: { roles: ['support'] } })).toString('base64url');
          return send(res, 200, { access_token: `oauth_${randomBytes(6).toString('hex')}`, token_type: 'Bearer', expires_in: lifetime, refresh_token: refresh, scope: form.get('scope') ?? '', id_token: `e30.${claims}.` });
        }

        // A tiny GraphQL endpoint: it answers introspection with a fixed schema, and any other query with data.
        if (resource === 'graphql' && method === 'POST') {
          const body = await readJson(req);
          res.setHeader('Access-Control-Allow-Origin', '*');
          if (String(body?.query ?? '').includes('__schema')) {
            res.setHeader('Content-Type', 'application/json');
            return res.end(readFileSync(new URL('./tests/fixtures/graphql-introspection.json', import.meta.url)));
          }
          const field = /\{\s*(\w+)/.exec(String(body?.query ?? '').replace(/^[^{]*/, ''))?.[1] ?? 'unknown';
          const site = (c: any) => ({ id: c.id, name: c.name, region: String(c.region).toUpperCase(), capacity: c.capacity, reservations: [] });
          const data = field === 'campsites' ? campsites.map(site) : field === 'campsite' ? site(campsites.find((c) => c.id === body?.variables?.id) ?? campsites[0]) : null;
          return send(res, 200, data === null ? { errors: [{ message: `Cannot query field "${field}".` }] } : { data: { [field]: data } });
        }

        // A short Server-Sent Events stream, to try streaming responses.
        if (resource === 'events' && method === 'GET') {
          const count = Math.min(Number(url.searchParams.get('count') ?? 4), 50);
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
          let sent = 0;
          const timer = setInterval(() => {
            sent++;
            res.write(`event: availability\ndata: ${JSON.stringify({ campsite_id: campsites[sent % campsites.length].id, free: 5 - (sent % 5), n: sent })}\n\n`);
            if (sent >= count) {
              clearInterval(timer);
              res.end();
            }
          }, 150);
          req.on('close', () => clearInterval(timer));
          return;
        }

        // OpenID Connect discovery for the pretend provider above.
        if (resource === '.well-known' && id === 'openid-configuration') {
          return send(res, 200, {
            issuer: 'http://localhost/mock/v1',
            authorization_endpoint: '/mock/v1/oauth/authorize',
            token_endpoint: '/mock/v1/oauth/token',
            grant_types_supported: ['authorization_code', 'client_credentials'],
            scopes_supported: ['openid', 'profile'],
          });
        }

        if (resource === 'guests' && id === 'me') {
          if (!bearer && !apiKey) return fail(res, 401, 'unauthorized', 'Send a bearer token or an X-API-Key header.');
          return send(res, 200, guest);
        }

        return fail(res, 404, 'not_found', 'Unknown route.');
      });
    },
  };
}

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Builds the standalone app into dist/app. The embeddable bundle has its own
// config in vite.lib.config.ts.
export default defineConfig({
  base: './',
  plugins: [react(), containerQueries(), sampleApiMock()],
  define: { __KAGGER_VERSION__: JSON.stringify(pkg.version) },
  // Fonts are small; inlining them keeps the stylesheet self-contained.
  build: { outDir: 'dist/app', emptyOutDir: true, assetsInlineLimit: 64 * 1024 },
});
