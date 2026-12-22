import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { digestAuthorization, md5, parseChallenge } from '../src/lib/digest';
import { buildModel } from '../src/lib/openapi';
import { buildRequest, initialValues, sendRequest } from '../src/lib/request';
import { LANGS, renderSnippet } from '../src/lib/snippets';

describe('md5', () => {
  it('matches the reference values', () => {
    expect(md5('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(md5('The quick brown fox jumps over the lazy dog')).toBe('9e107d9d372bb6826bd81d3542a419d6');
    for (const text of ['a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'ភាសាខ្មែរ'.repeat(40)]) expect(md5(text)).toBe(createHash('md5').update(text).digest('hex'));
  });
});

describe('Digest', () => {
  it('reads a challenge', () => {
    expect(parseChallenge('Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b", opaque="5ccc", algorithm=MD5')).toEqual({ realm: 'testrealm@host.com', nonce: 'dcd98b', opaque: '5ccc', algorithm: 'MD5', qop: ['auth', 'auth-int'] });
    expect(parseChallenge('Basic realm="x"')).toBeNull();
    expect(parseChallenge(null)).toBeNull();
  });

  it('computes the response from RFC 2617', async () => {
    const challenge = parseChallenge('Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"')!;
    const header = await digestAuthorization(challenge, { method: 'GET', uri: '/dir/index.html' }, { username: 'Mufasa', password: 'Circle Of Life' }, { cnonce: '0a4f113b', nc: 1 });
    expect(header).toContain('response="6629fae49393a05397450978507c4ef1"');
    expect(header).toContain('qop=auth, nc=00000001, cnonce="0a4f113b"');
  });

  it('computes the SHA-256 response from RFC 7616', async () => {
    const challenge = parseChallenge('Digest realm="http-auth@example.org", qop="auth, auth-int", algorithm=SHA-256, nonce="7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v", opaque="FQhe/qaU925kfnzjCev0ciny7QMkPqMAFRtzCUYo5tdS"')!;
    const header = await digestAuthorization(challenge, { method: 'GET', uri: '/dir/index.html' }, { username: 'Mufasa', password: 'Circle of Life' }, { cnonce: 'f2/wE4q74E6zIJEtWaHKaf5wv/H5QzzpXusqGemxURZJ', nc: 1 });
    expect(header).toContain('response="753927fa0e85d155564e2e272a28d1802ca10daf4496794697cf8db5856cb6c1"');
  });

  it('refuses what it cannot do', async () => {
    await expect(digestAuthorization({ realm: 'r', nonce: 'n', algorithm: 'SHA-512-256', qop: ['auth'] }, { method: 'GET', uri: '/' }, { username: 'u', password: 'p' })).rejects.toThrow('not supported');
    await expect(digestAuthorization({ realm: 'r', nonce: 'n', algorithm: 'MD5', qop: ['auth-int'] }, { method: 'GET', uri: '/' }, { username: 'u', password: 'p' })).rejects.toThrow('not supported');
  });
});

describe('sending credentials', () => {
  const ok = { responses: { 200: { description: 'ok' } } };
  const model = buildModel(
    {
      openapi: '3.0.3',
      info: { title: 'Auth', version: '1' },
      paths: {
        '/digest': { get: { operationId: 'digest', security: [{ digestAuth: [] }], ...ok } },
        '/cookie': { get: { operationId: 'cookie', security: [{ session: [] }], parameters: [{ name: 'tenant', in: 'cookie', schema: { type: 'string' }, example: 'acme' }], ...ok } },
      },
      components: { securitySchemes: { digestAuth: { type: 'http', scheme: 'Digest' }, session: { type: 'apiKey', in: 'cookie', name: 'sid' } } },
    },
    'http://localhost/',
  );
  const op = (id: string) => model.operations.find((o) => o.operationId === id)!;
  let server: Server;
  let base = '';
  const seen: { url: string; authorization?: string; cookie?: string }[] = [];

  beforeAll(async () => {
    const h = (text: string) => createHash('md5').update(text).digest('hex');
    server = createServer((request, response) => {
      seen.push({ url: request.url!, authorization: request.headers.authorization, cookie: request.headers.cookie });
      if (request.url!.startsWith('/cookie')) return response.writeHead(request.headers.cookie?.includes('sid=s3cret') ? 200 : 401).end();
      const given = Object.fromEntries([...(request.headers.authorization ?? '').matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]+))/g)].map((m) => [m[1], m[2] ?? m[3]]));
      const expected = h(`${h('ada:kagger:l0velace')}:${given.nonce}:${given.nc}:${given.cnonce}:auth:${h(`GET:${given.uri}`)}`);
      if (given.response && given.response === expected && given.nonce === 'n0nce' && given.uri === request.url) return response.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      response.writeHead(401, { 'www-authenticate': 'Digest realm="kagger", qop="auth", nonce="n0nce", opaque="0paque"' }).end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(() => server.close());

  it('answers a Digest challenge and repeats the request', async () => {
    const built = buildRequest(op('digest'), base, { ...initialValues(op('digest')), params: {} }, model.securitySchemes, { digestAuth: 'ada:l0velace' }, false);
    expect(built.headers.Authorization).toBeUndefined();
    expect(built.digest).toEqual({ username: 'ada', password: 'l0velace' });
    const response = await sendRequest({ ...built, url: `${built.url}?page=2` });
    expect(response.status).toBe(200);
    expect(seen.filter((r) => r.url.startsWith('/digest')).map((r) => Boolean(r.authorization))).toEqual([false, true]);
    expect(seen.at(-1)!.authorization).toContain('uri="/digest?page=2"');
  });

  it('shows the 401 when the password is wrong', async () => {
    const built = buildRequest(op('digest'), base, initialValues(op('digest')), model.securitySchemes, { digestAuth: 'ada:wrong' }, false);
    expect((await sendRequest(built)).status).toBe(401);
  });

  it('sends cookie keys and cookie parameters', async () => {
    const built = buildRequest(op('cookie'), base, initialValues(op('cookie')), model.securitySchemes, { session: 's3cret' }, false);
    expect(built.cookies).toEqual([['tenant', 'acme'], ['sid', 's3cret']]);
    expect((await sendRequest(built)).status).toBe(200);
    expect(seen.at(-1)!.cookie).toBe('tenant=acme; sid=s3cret');
  });

  it('shows cookies and Digest in code samples', () => {
    expect(buildRequest(op('cookie'), base, initialValues(op('cookie')), model.securitySchemes, {}, true).headers.Cookie).toBe('tenant=acme; sid=<api-key>');
    expect(buildRequest(op('digest'), base, initialValues(op('digest')), model.securitySchemes, {}, true).headers.Authorization).toMatch(/^Digest username="<username>"/);
  });
});

describe('code samples for credentials made per request', () => {
  const model = buildModel(
    {
      openapi: '3.0.3',
      info: { title: 'Signed', version: '1' },
      paths: {
        '/signed': { get: { operationId: 'signed', security: [{ sig: [] }], responses: { 200: { description: 'ok' } } } },
        '/bound': { get: { operationId: 'bound', security: [{ dpop: [] }], responses: { 200: { description: 'ok' } } } },
        '/plain': { get: { operationId: 'plain', security: [{ bearer: [] }], responses: { 200: { description: 'ok' } } } },
      },
      components: {
        securitySchemes: {
          sig: { type: 'apiKey', in: 'header', name: 'Signature' },
          dpop: { type: 'http', scheme: 'DPoP' },
          bearer: { type: 'http', scheme: 'bearer' },
        },
      },
    },
    'https://api.test/openapi.json',
  );
  const sample = (id: string, placeholders = true) => {
    const op = model.operations.find((o) => o.operationId === id)!;
    return buildRequest(op, 'https://api.test', initialValues(op), model.securitySchemes, {}, placeholders);
  };

  it('says in every language that a signed sample cannot be run as shown', () => {
    for (const { id } of LANGS) {
      const code = renderSnippet(id, sample('signed'));
      expect(code, id).toMatch(/^(<\?php\n\n)?(#|\/\/) Not runnable as shown: the Signature-Input and Signature headers are placeholders\./);
      expect(code, id).toContain('RFC 9421');
      expect(renderSnippet(id, sample('bound')), id).toContain('the token and the DPoP proof are placeholders');
    }
  });

  it('leaves other samples, and the request that is really sent, alone', () => {
    expect(renderSnippet('curl', sample('plain'))).toMatch(/^curl /);
    expect(sample('signed', false).unsigned).toBeUndefined();
    expect(renderSnippet('curl', sample('signed', false))).toMatch(/^curl /);
  });
});
