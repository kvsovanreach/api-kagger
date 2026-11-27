import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
          } else if (grant === 'client_credentials') {
            if (!basicSecret) return oauthError('invalid_client', 'A client secret is required for this grant');
          } else if (grant === 'password') {
            if (!form.get('username') || !form.get('password')) return oauthError('invalid_grant', 'Wrong username or password');
          } else {
            return oauthError('unsupported_grant_type', `Unsupported grant type ${grant}`);
          }
          return send(res, 200, { access_token: `oauth_${randomBytes(6).toString('hex')}`, token_type: 'Bearer', expires_in: 3600, scope: form.get('scope') ?? '' });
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
  plugins: [react(), sampleApiMock()],
  define: { __KAGGER_VERSION__: JSON.stringify(pkg.version) },
  build: { outDir: 'dist/app', emptyOutDir: true },
});
