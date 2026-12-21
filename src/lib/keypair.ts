/**
 * Key-pair credentials: a system proves itself with a private key it never
 * sends, instead of a secret that travels. Two schemes are built on that:
 *
 *  - HTTP Message Signatures (RFC 9421): every request is signed, with a
 *    digest of its body (RFC 9530). There is no token.
 *  - A short-lived token bound to the key: asked for with a signed statement
 *    (`private_key_jwt`, RFC 7523) and sent with a proof made for each
 *    request (DPoP, RFC 9449).
 *
 * The private key is imported as a key the page cannot read back, and is
 * kept in memory only: it is never written to storage.
 */

export type SignatureAlgorithm = 'ecdsa-p256-sha256' | 'ecdsa-p384-sha384' | 'ed25519' | 'rsa-pss-sha512';

export interface SigningKey {
  /** The algorithm name used in `Signature-Input` (RFC 9421). */
  algorithm: SignatureAlgorithm;
  /** The algorithm name used in a JWT header. */
  jwtAlgorithm: 'ES256' | 'ES384' | 'EdDSA' | 'PS256';
  /** The public half, as a JWK: goes into a DPoP proof's header. */
  publicJwk: JsonWebKey;
  /** Signs the bytes; the result is in the form both schemes want (raw r‖s for ECDSA). */
  sign(data: Uint8Array): Promise<Uint8Array>;
  /** Signs for a JWT. Differs from `sign` only for RSA, where a JWT uses SHA-256. */
  signJwt(data: Uint8Array): Promise<Uint8Array>;
}

const encoder = new TextEncoder();
const base64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const base64url = (value: Uint8Array | string | object): string =>
  base64(value instanceof Uint8Array ? value : encoder.encode(typeof value === 'string' ? value : JSON.stringify(value)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const sha256 = async (bytes: Uint8Array): Promise<Uint8Array> => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
/** A unique text for `nonce` and `jti`: a request, a statement or a proof works once. */
const unique = (): string => base64url(crypto.getRandomValues(new Uint8Array(18)));

const ATTEMPTS: { algorithm: SignatureAlgorithm; jwtAlgorithm: SigningKey['jwtAlgorithm']; importAs: AlgorithmIdentifier | EcKeyImportParams | RsaHashedImportParams; signAs: AlgorithmIdentifier | EcdsaParams | RsaPssParams }[] = [
  { algorithm: 'ecdsa-p256-sha256', jwtAlgorithm: 'ES256', importAs: { name: 'ECDSA', namedCurve: 'P-256' }, signAs: { name: 'ECDSA', hash: 'SHA-256' } },
  { algorithm: 'ecdsa-p384-sha384', jwtAlgorithm: 'ES384', importAs: { name: 'ECDSA', namedCurve: 'P-384' }, signAs: { name: 'ECDSA', hash: 'SHA-384' } },
  { algorithm: 'ed25519', jwtAlgorithm: 'EdDSA', importAs: { name: 'Ed25519' }, signAs: { name: 'Ed25519' } },
  { algorithm: 'rsa-pss-sha512', jwtAlgorithm: 'PS256', importAs: { name: 'RSA-PSS', hash: 'SHA-512' }, signAs: { name: 'RSA-PSS', saltLength: 64 } },
];
const PRIVATE_JWK_FIELDS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k'];

/**
 * Reads a private key: PKCS#8 PEM (`-----BEGIN PRIVATE KEY-----`) or a JWK.
 * EC P-256, EC P-384, Ed25519 and RSA are accepted. The key that comes back
 * can sign but cannot be exported again.
 */
export async function importSigningKey(text: string): Promise<SigningKey> {
  if (!globalThis.crypto?.subtle) throw new Error('Signing needs a secure page (HTTPS or localhost).');
  const source = text.trim();
  if (!source) throw new Error('Paste the private key, or choose its file.');
  let jwk: JsonWebKey | null = null;
  let der: Uint8Array | null = null;
  if (source.startsWith('{')) {
    try {
      jwk = JSON.parse(source);
    } catch {
      throw new Error('That looks like a JWK, but it is not valid JSON.');
    }
    if (!jwk || typeof jwk.d !== 'string') throw new Error('That JWK has no private part ("d"). The private key is needed to sign.');
  } else {
    const kind = /-----BEGIN ([A-Z0-9 ]+)-----/.exec(source)?.[1];
    if (kind === 'PUBLIC KEY' || kind === 'CERTIFICATE') throw new Error('That is a public key. Signing needs the private key, which stays in this browser tab.');
    if (kind === 'ENCRYPTED PRIVATE KEY') throw new Error('That key is protected by a passphrase. Decrypt it first: openssl pkcs8 -in key.pem -out plain.pem');
    if (kind === 'EC PRIVATE KEY' || kind === 'RSA PRIVATE KEY') throw new Error(`That key is in the older "${kind}" form. Convert it first: openssl pkcs8 -topk8 -nocrypt -in key.pem -out pkcs8.pem`);
    if (kind === 'OPENSSH PRIVATE KEY') throw new Error('That is an OpenSSH key. A PKCS#8 key is needed: ssh-keygen -p -m PKCS8 -f key');
    if (kind && kind !== 'PRIVATE KEY') throw new Error(`"${kind}" is not a private key this page can use. A PKCS#8 "PRIVATE KEY" is needed.`);
    const body = source.replace(/-----[A-Z0-9 ]+-----/g, '').replace(/\s+/g, '');
    try {
      der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    } catch {
      throw new Error('The key could not be read: it is not PEM text.');
    }
  }

  for (const attempt of ATTEMPTS) {
    try {
      // Imported once so the public half can be read, then again as a key that cannot be read back.
      const readable = jwk ? await crypto.subtle.importKey('jwk', jwk, attempt.importAs, true, ['sign']) : await crypto.subtle.importKey('pkcs8', der as BufferSource, attempt.importAs, true, ['sign']);
      const full = await crypto.subtle.exportKey('jwk', readable);
      const publicJwk = Object.fromEntries(Object.entries(full).filter(([name]) => !PRIVATE_JWK_FIELDS.includes(name) && !['key_ops', 'ext', 'alg', 'use'].includes(name))) as JsonWebKey;
      const locked = await crypto.subtle.importKey('jwk', full, attempt.importAs, false, ['sign']);
      const sign = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.sign(attempt.signAs, locked, data as BufferSource));
      let signJwt = sign;
      if (attempt.algorithm === 'rsa-pss-sha512') {
        // A JWT signed with RSA uses SHA-256 (PS256); the request signature above uses SHA-512.
        const forJwt = await crypto.subtle.importKey('jwk', { ...full, alg: 'PS256' }, { name: 'RSA-PSS', hash: 'SHA-256' }, false, ['sign']);
        signJwt = async (data) => new Uint8Array(await crypto.subtle.sign({ name: 'RSA-PSS', saltLength: 32 }, forJwt, data as BufferSource));
      }
      return { algorithm: attempt.algorithm, jwtAlgorithm: attempt.jwtAlgorithm, publicJwk, sign, signJwt };
    } catch {
      /* not this kind of key: try the next */
    }
  }
  throw new Error('The key could not be used. EC P-256, EC P-384, Ed25519 and RSA private keys are supported, as PKCS#8 PEM or JWK.');
}

/* ───────── Keys in use, in memory only ───────── */

const keys = new Map<string, SigningKey>();
/** Remembers a key for a client id until the page is closed or reloaded. */
export const rememberKey = (keyId: string, key: SigningKey): void => void keys.set(keyId, key);
export const keyFor = (keyId: string): SigningKey | undefined => keys.get(keyId);
export const forgetKey = (keyId: string): void => void keys.delete(keyId);

/* ───────── HTTP Message Signatures (RFC 9421) ───────── */

export interface SignableRequest {
  method: string;
  /** The full address, with its query: it is signed as written. */
  url: string;
  headers: Record<string, string>;
  /** The body exactly as it will be sent. */
  body?: Uint8Array;
}

export interface SignatureOptions {
  /** Seconds the signature is valid for. Default 120; servers commonly allow 300 at most. */
  validFor?: number;
  /** The signature's name in the two headers. Default `sig1`. */
  label?: string;
  /** Other headers to sign as well, by name. They must be sent. */
  alsoSign?: string[];
  /** For tests: fixed values instead of the clock and a random nonce. */
  now?: number;
  nonce?: string;
}

/** `Content-Digest` for a body (RFC 9530). */
export async function contentDigest(body: Uint8Array): Promise<string> {
  return `sha-256=:${base64(await sha256(body))}:`;
}

/**
 * The headers that sign a request: `Signature-Input`, `Signature` and, when
 * there is a body, `Content-Digest`. The method and the whole address are
 * always signed; a body's content type and digest are signed with it.
 */
export async function signatureHeaders(request: SignableRequest, keyId: string, key: SigningKey, options: SignatureOptions = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const find = (name: string) => Object.entries({ ...request.headers, ...headers }).find(([header]) => header.toLowerCase() === name)?.[1];
  const covered = ['@method', '@target-uri'];
  const hasBody = request.body !== undefined && (request.body.length > 0 || /^(POST|PUT|PATCH)$/i.test(request.method));
  if (hasBody) {
    headers['Content-Digest'] = await contentDigest(request.body ?? new Uint8Array());
    if (find('content-type') !== undefined) covered.push('content-type');
    covered.push('content-digest');
  }
  for (const name of options.alsoSign ?? []) if (!covered.includes(name.toLowerCase())) covered.push(name.toLowerCase());

  const created = Math.floor(options.now ?? Date.now() / 1000);
  const quoted = (value: string) => `"${value.replace(/(["\\])/g, '\\$1')}"`;
  const params = `(${covered.map((name) => `"${name}"`).join(' ')});created=${created};expires=${created + (options.validFor ?? 120)};nonce=${quoted(options.nonce ?? unique())};keyid=${quoted(keyId)};alg="${key.algorithm}"`;
  const lines = covered.map((name) => {
    if (name === '@method') return `"@method": ${request.method.toUpperCase()}`;
    if (name === '@target-uri') return `"@target-uri": ${request.url}`;
    const value = find(name);
    if (value === undefined) throw new Error(`The ${name} header is to be signed, but the request does not send it.`);
    return `"${name}": ${value.trim()}`;
  });
  lines.push(`"@signature-params": ${params}`);

  const label = options.label ?? 'sig1';
  headers['Signature-Input'] = `${label}=${params}`;
  headers.Signature = `${label}=:${base64(await key.sign(encoder.encode(lines.join('\n'))))}:`;
  return headers;
}

/* ───────── A token bound to the key, with a proof per request (RFC 7523, RFC 9449) ───────── */

async function jwt(key: SigningKey, header: object, claims: object): Promise<string> {
  const signed = `${base64url({ alg: key.jwtAlgorithm, ...header })}.${base64url(claims)}`;
  return `${signed}.${base64url(await key.signJwt(encoder.encode(signed)))}`;
}

/** The signed statement a client sends to the token endpoint in place of a secret. */
export function clientAssertion(clientId: string, key: SigningKey, audience: string, now = Date.now() / 1000): Promise<string> {
  return jwt(key, { typ: 'JWT' }, { iss: clientId, sub: clientId, aud: audience, iat: Math.floor(now), exp: Math.floor(now) + 60, jti: unique() });
}

/** The proof that goes with one request: it names the method, the address, the token and the body. */
export async function dpopProof(request: SignableRequest, key: SigningKey, accessToken?: string, now = Date.now() / 1000): Promise<string> {
  const claims: Record<string, unknown> = { htm: request.method.toUpperCase(), htu: request.url.split(/[?#]/)[0], iat: Math.floor(now), jti: unique() };
  if (accessToken) claims.ath = base64url(await sha256(encoder.encode(accessToken)));
  // Not part of RFC 9449: servers that ask for it check that the body is the one that was proved.
  if (/^(POST|PUT|PATCH)$/i.test(request.method)) claims.bsh = base64url(await sha256(request.body ?? new Uint8Array()));
  return jwt(key, { typ: 'dpop+jwt', jwk: key.publicJwk }, claims);
}

interface BoundToken {
  token: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}
const tokens = new Map<string, BoundToken>();

/**
 * A token for this client, bound to its key: the one in hand while it has a
 * minute left, otherwise a new one from the token endpoint.
 */
export async function boundToken(tokenUrl: string, clientId: string, key: SigningKey, scope?: string, fetcher: typeof fetch = fetch): Promise<string> {
  const cacheKey = `${tokenUrl}|${clientId}|${scope ?? ''}`;
  const held = tokens.get(cacheKey);
  if (held && held.expiresAt - Date.now() > 60_000) return held.token;

  const form = new URLSearchParams({
    grant_type: 'client_credentials',
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: await clientAssertion(clientId, key, tokenUrl),
  });
  if (scope) form.set('scope', scope);
  let response: Response;
  try {
    response = await fetcher(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', DPoP: await dpopProof({ method: 'POST', url: tokenUrl, headers: {} }, key) },
      body: form,
    });
  } catch {
    throw new Error(`Could not reach the token endpoint (${tokenUrl}). It may be down, or it may not allow requests from this page.`);
  }
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text);
  } catch {
    /* an error page, perhaps */
  }
  if (!response.ok || typeof data.access_token !== 'string') {
    const reason = [data.error, data.error_description ?? data.detail].filter(Boolean).join(': ') || `${response.status} ${response.statusText}`;
    throw new Error(`The token endpoint refused the client: ${String(reason)}.`);
  }
  const lifetime = Number(data.expires_in);
  tokens.set(cacheKey, { token: data.access_token, expiresAt: Date.now() + (Number.isFinite(lifetime) && lifetime > 0 ? lifetime : 300) * 1000 });
  return data.access_token;
}

/** Drops tokens in hand: after a 401, or when the key or client changes. */
export const forgetTokens = (): void => tokens.clear();

/** The headers for one request made with a key-bound token. */
export async function dpopHeaders(request: SignableRequest, tokenUrl: string, clientId: string, key: SigningKey, scope?: string, fetcher: typeof fetch = fetch): Promise<Record<string, string>> {
  const token = await boundToken(tokenUrl, clientId, key, scope, fetcher);
  return { Authorization: `DPoP ${token}`, DPoP: await dpopProof(request, key, token) };
}
