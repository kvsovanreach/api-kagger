import { constants, createHash, createPublicKey, generateKeyPairSync, verify, type KeyObject } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { boundToken, clientAssertion, contentDigest, dpopHeaders, dpopProof, forgetTokens, importSigningKey, signatureHeaders, type SignatureAlgorithm } from '../src/lib/keypair';

const pem = (key: KeyObject) => key.export({ type: 'pkcs8', format: 'pem' }) as string;
const PAIRS = {
  'ecdsa-p256-sha256': generateKeyPairSync('ec', { namedCurve: 'P-256' }),
  'ecdsa-p384-sha384': generateKeyPairSync('ec', { namedCurve: 'P-384' }),
  ed25519: generateKeyPairSync('ed25519'),
  'rsa-pss-sha512': generateKeyPairSync('rsa', { modulusLength: 2048 }),
} as const;
const JWT_ALG = { 'ecdsa-p256-sha256': 'ES256', 'ecdsa-p384-sha384': 'ES384', ed25519: 'EdDSA', 'rsa-pss-sha512': 'PS256' } as const;

/** Checks a signature the way a server following RFC 9421 does: rebuild what was signed, then verify it. */
function verifyRequest(request: { method: string; url: string; headers: Record<string, string> }, publicKey: KeyObject, algorithm: SignatureAlgorithm): boolean {
  const input = request.headers['Signature-Input'];
  const label = input.slice(0, input.indexOf('='));
  const params = input.slice(label.length + 1);
  const covered = [...params.slice(1, params.indexOf(')')).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const lower = Object.fromEntries(Object.entries(request.headers).map(([name, value]) => [name.toLowerCase(), value]));
  const lines = covered.map((name) => `"${name}": ${name === '@method' ? request.method : name === '@target-uri' ? request.url : lower[name]}`);
  lines.push(`"@signature-params": ${params}`);
  const signature = Buffer.from(/=:(.*):$/.exec(request.headers.Signature)![1], 'base64');
  const message = Buffer.from(lines.join('\n'));
  if (algorithm === 'ed25519') return verify(null, message, publicKey, signature);
  if (algorithm === 'rsa-pss-sha512') return verify('sha512', message, { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 64 }, signature);
  return verify(algorithm === 'ecdsa-p256-sha256' ? 'sha256' : 'sha384', message, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature);
}

function verifyJwt(token: string, publicKey: KeyObject, algorithm: SignatureAlgorithm): { header: any; claims: any; valid: boolean } {
  const [head, body, signature] = token.split('.');
  const message = Buffer.from(`${head}.${body}`);
  const raw = Buffer.from(signature, 'base64url');
  const valid =
    algorithm === 'ed25519'
      ? verify(null, message, publicKey, raw)
      : algorithm === 'rsa-pss-sha512'
        ? verify('sha256', message, { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, raw)
        : verify(algorithm === 'ecdsa-p256-sha256' ? 'sha256' : 'sha384', message, { key: publicKey, dsaEncoding: 'ieee-p1363' }, raw);
  return { header: JSON.parse(Buffer.from(head, 'base64url').toString()), claims: JSON.parse(Buffer.from(body, 'base64url').toString()), valid };
}

describe('reading a private key', () => {
  it.each(Object.keys(PAIRS) as SignatureAlgorithm[])('recognises a %s key from its PEM', async (algorithm) => {
    const key = await importSigningKey(pem(PAIRS[algorithm].privateKey));
    expect(key.algorithm).toBe(algorithm);
    expect(key.jwtAlgorithm).toBe(JWT_ALG[algorithm]);
    // The public half is there for a proof's header; nothing private is.
    expect(Object.keys(key.publicJwk).some((field) => ['d', 'p', 'q', 'dp', 'dq', 'qi'].includes(field))).toBe(false);
    expect(createPublicKey({ key: key.publicJwk as any, format: 'jwk' }).equals(PAIRS[algorithm].publicKey)).toBe(true);
  });

  it('reads a JWK too', async () => {
    const jwk = PAIRS['ecdsa-p256-sha256'].privateKey.export({ format: 'jwk' });
    expect((await importSigningKey(JSON.stringify(jwk))).algorithm).toBe('ecdsa-p256-sha256');
  });

  it('says what is wrong with a key it cannot use', async () => {
    const pair = PAIRS['ecdsa-p256-sha256'];
    await expect(importSigningKey(pair.publicKey.export({ type: 'spki', format: 'pem' }) as string)).rejects.toThrow('public key');
    await expect(importSigningKey(pair.privateKey.export({ type: 'sec1', format: 'pem' }) as string)).rejects.toThrow('openssl pkcs8 -topk8');
    await expect(importSigningKey(PAIRS['rsa-pss-sha512'].privateKey.export({ type: 'pkcs1', format: 'pem' }) as string)).rejects.toThrow('openssl pkcs8 -topk8');
    await expect(importSigningKey(pair.privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'x' }) as string)).rejects.toThrow('passphrase');
    await expect(importSigningKey(JSON.stringify(pair.publicKey.export({ format: 'jwk' })))).rejects.toThrow('no private part');
    await expect(importSigningKey('-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----')).rejects.toThrow('could not be used');
    await expect(importSigningKey('  ')).rejects.toThrow('Paste the private key');
  });
});

describe('a page the browser does not trust with keys', () => {
  it('says that signing needs https or localhost, rather than blaming the key', async () => {
    const real = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
    Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues: real.get ? real.get.call(globalThis).getRandomValues : real.value.getRandomValues }, configurable: true });
    try {
      await expect(importSigningKey(JSON.stringify({ kty: 'EC', crv: 'P-256', d: 'x', x: 'x', y: 'x' }))).rejects.toThrow(/secure page \(HTTPS or localhost\)/);
    } finally {
      Object.defineProperty(globalThis, 'crypto', real);
    }
  });
});

describe('signing a request (RFC 9421)', () => {
  it.each(Object.keys(PAIRS) as SignatureAlgorithm[])('signs with %s in a way a server can verify', async (algorithm) => {
    const key = await importSigningKey(pem(PAIRS[algorithm].privateKey));
    const body = new TextEncoder().encode('{"text":"សួស្តី"}');
    const request = { method: 'POST', url: 'https://ocr-api.example.gov.kh/v1/jobs?priority=high&tag=a%20b', headers: { 'Content-Type': 'application/json' }, body };
    const signed = { ...request, headers: { ...request.headers, ...(await signatureHeaders(request, 'occ_client_1', key)) } };
    expect(signed.headers['Signature-Input']).toMatch(new RegExp(`^sig1=\\("@method" "@target-uri" "content-type" "content-digest"\\);created=\\d+;expires=\\d+;nonce="[\\w-]{8,128}";keyid="occ_client_1";alg="${algorithm}"$`));
    expect(signed.headers['Content-Digest']).toBe(`sha-256=:${createHash('sha256').update(body).digest('base64')}:`);
    expect(verifyRequest(signed, PAIRS[algorithm].publicKey, algorithm)).toBe(true);
    // Anything that was signed and then changed no longer verifies.
    expect(verifyRequest({ ...signed, url: signed.url.replace('high', 'low') }, PAIRS[algorithm].publicKey, algorithm)).toBe(false);
    expect(verifyRequest({ ...signed, method: 'PUT' }, PAIRS[algorithm].publicKey, algorithm)).toBe(false);
    expect(verifyRequest({ ...signed, headers: { ...signed.headers, 'Content-Digest': await contentDigest(new TextEncoder().encode('{}')) } }, PAIRS[algorithm].publicKey, algorithm)).toBe(false);
    if (algorithm.startsWith('ecdsa')) expect(Buffer.from(/=:(.*):$/.exec(signed.headers.Signature)![1], 'base64')).toHaveLength(algorithm === 'ecdsa-p256-sha256' ? 64 : 96);
  });

  it('signs a request without a body with its method and address only', async () => {
    const key = await importSigningKey(pem(PAIRS.ed25519.privateKey));
    const headers = await signatureHeaders({ method: 'get', url: 'https://api.example/v1/jobs?status=done&limit=5', headers: {} }, 'occ_1', key, { now: 1797300000, nonce: 'fixed-nonce-1', validFor: 300 });
    expect(headers['Content-Digest']).toBeUndefined();
    expect(headers['Signature-Input']).toBe('sig1=("@method" "@target-uri");created=1797300000;expires=1797300300;nonce="fixed-nonce-1";keyid="occ_1";alg="ed25519"');
    expect(verifyRequest({ method: 'GET', url: 'https://api.example/v1/jobs?status=done&limit=5', headers }, PAIRS.ed25519.publicKey, 'ed25519')).toBe(true);
  });

  it('uses a new nonce every time, and can sign more headers', async () => {
    const key = await importSigningKey(pem(PAIRS['ecdsa-p256-sha256'].privateKey));
    const request = { method: 'DELETE', url: 'https://api.example/v1/jobs/7', headers: { 'X-Tenant': 'moi' } };
    const [one, two] = await Promise.all([signatureHeaders(request, 'c', key), signatureHeaders(request, 'c', key, { alsoSign: ['X-Tenant'], label: 'kagger' })]);
    expect(/nonce="([^"]+)"/.exec(one['Signature-Input'])![1]).not.toBe(/nonce="([^"]+)"/.exec(two['Signature-Input'])![1]);
    expect(two['Signature-Input'].startsWith('kagger=("@method" "@target-uri" "x-tenant");')).toBe(true);
    expect(verifyRequest({ ...request, headers: { ...request.headers, ...two } }, PAIRS['ecdsa-p256-sha256'].publicKey, 'ecdsa-p256-sha256')).toBe(true);
    await expect(signatureHeaders(request, 'c', key, { alsoSign: ['X-Missing'] })).rejects.toThrow('does not send it');
  });
});

describe('a token bound to the key, with a proof per request', () => {
  it.each(Object.keys(PAIRS) as SignatureAlgorithm[])('makes a statement and a proof a server can verify (%s)', async (algorithm) => {
    const key = await importSigningKey(pem(PAIRS[algorithm].privateKey));
    const statement = verifyJwt(await clientAssertion('occ_1', key, 'https://api.example/v1/oauth/token', 1797300000), PAIRS[algorithm].publicKey, algorithm);
    expect(statement.valid).toBe(true);
    expect(statement.header).toEqual({ alg: JWT_ALG[algorithm], typ: 'JWT' });
    expect(statement.claims).toMatchObject({ iss: 'occ_1', sub: 'occ_1', aud: 'https://api.example/v1/oauth/token', iat: 1797300000, exp: 1797300060 });
    expect(statement.claims.jti.length).toBeGreaterThanOrEqual(8);

    const body = new TextEncoder().encode('file bytes');
    const proof = verifyJwt(await dpopProof({ method: 'post', url: 'https://api.example/v1/ocr?lang=km', headers: {}, body }, key, 'oca_token', 1797300000), PAIRS[algorithm].publicKey, algorithm);
    expect(proof.valid).toBe(true);
    expect(proof.header.typ).toBe('dpop+jwt');
    expect(createPublicKey({ key: proof.header.jwk, format: 'jwk' }).equals(PAIRS[algorithm].publicKey)).toBe(true);
    expect(proof.claims).toMatchObject({ htm: 'POST', htu: 'https://api.example/v1/ocr', iat: 1797300000, ath: createHash('sha256').update('oca_token').digest('base64url'), bsh: createHash('sha256').update(body).digest('base64url') });
  });

  it('asks for a token once, keeps it, and sends it with a proof', async () => {
    forgetTokens();
    const key = await importSigningKey(pem(PAIRS['ecdsa-p256-sha256'].privateKey));
    const calls: { url: string; form: URLSearchParams; dpop: string }[] = [];
    const tokenEndpoint = (async (url: string, init: RequestInit) => {
      calls.push({ url, form: init.body as URLSearchParams, dpop: (init.headers as Record<string, string>).DPoP });
      return new Response(JSON.stringify({ access_token: `oca_${calls.length}`, token_type: 'DPoP', expires_in: 600 }), { status: 200 });
    }) as unknown as typeof fetch;
    const request = { method: 'GET', url: 'https://api.example/v1/jobs?limit=5', headers: {} };
    const first = await dpopHeaders(request, 'https://api.example/v1/oauth/token', 'occ_1', key, 'read', tokenEndpoint);
    const second = await dpopHeaders(request, 'https://api.example/v1/oauth/token', 'occ_1', key, 'read', tokenEndpoint);
    expect(calls).toHaveLength(1);
    expect(calls[0].form.get('grant_type')).toBe('client_credentials');
    expect(calls[0].form.get('client_assertion_type')).toBe('urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
    expect(calls[0].form.get('scope')).toBe('read');
    expect(verifyJwt(calls[0].form.get('client_assertion')!, PAIRS['ecdsa-p256-sha256'].publicKey, 'ecdsa-p256-sha256').valid).toBe(true);
    expect(first.Authorization).toBe('DPoP oca_1');
    expect(second.Authorization).toBe('DPoP oca_1');
    // A proof works once: each request gets its own.
    expect(first.DPoP).not.toBe(second.DPoP);
    const proof = verifyJwt(first.DPoP, PAIRS['ecdsa-p256-sha256'].publicKey, 'ecdsa-p256-sha256');
    expect(proof.valid).toBe(true);
    expect(proof.claims.bsh).toBeUndefined();
  });

  it('explains a refusal from the token endpoint', async () => {
    forgetTokens();
    const key = await importSigningKey(pem(PAIRS.ed25519.privateKey));
    const refuse = (async () => new Response(JSON.stringify({ error: 'invalid_client', error_description: 'unknown client' }), { status: 401 })) as unknown as typeof fetch;
    await expect(boundToken('https://api.example/token', 'nobody', key, undefined, refuse)).rejects.toThrow('invalid_client: unknown client');
  });
});
