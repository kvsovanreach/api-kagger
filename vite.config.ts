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
