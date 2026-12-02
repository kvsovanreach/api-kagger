/**
 * HTTP Digest authentication (RFC 7616, and the older RFC 2617 form). The
 * server answers a first request with a challenge; the request is then sent
 * again with a response computed from the challenge and the password, which
 * itself never travels.
 */

const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

/** MD5 of a string (as UTF-8), in hex. Digest still names MD5 as its default, and Web Crypto does not offer it. */
export function md5(text: string): string {
  const input = new TextEncoder().encode(text);
  const length = (((input.length + 8) >>> 6) + 1) << 6;
  const bytes = new Uint8Array(length);
  bytes.set(input);
  bytes[input.length] = 0x80;
  const view = new DataView(bytes.buffer);
  view.setUint32(length - 8, (input.length * 8) >>> 0, true);
  view.setUint32(length - 4, Math.floor(input.length / 2 ** 29), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  for (let offset = 0; offset < length; offset += 64) {
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const sum = (a + f + K[i] + view.getUint32(offset + g * 4, true)) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << S[i]) | (sum >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((word, i) => out.setUint32(i * 4, word, true));
  return [...new Uint8Array(out.buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface DigestChallenge {
  realm: string;
  nonce: string;
  opaque?: string;
  algorithm: string;
  /** The protection levels the server offers, e.g. `['auth']`. Empty for the RFC 2069 form. */
  qop: string[];
}

/** Reads the Digest challenge out of a `WWW-Authenticate` header, or null when there is none. */
export function parseChallenge(header: string | null): DigestChallenge | null {
  const at = header?.search(/\bDigest\s/i) ?? -1;
  if (!header || at < 0) return null;
  const fields: Record<string, string> = {};
  for (const m of header.slice(at + 6).matchAll(/([a-z-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/gi)) {
    fields[m[1].toLowerCase()] = m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : m[3];
  }
  if (!fields.nonce) return null;
  return {
    realm: fields.realm ?? '',
    nonce: fields.nonce,
    opaque: fields.opaque,
    algorithm: fields.algorithm ?? 'MD5',
    qop: (fields.qop ?? '').split(',').map((part) => part.trim()).filter(Boolean),
  };
}

/** The `Authorization` header that answers a challenge. `uri` is the path and query being requested. */
export async function digestAuthorization(
  challenge: DigestChallenge,
  request: { method: string; uri: string },
  credentials: { username: string; password: string },
  // Fixed values make the result repeatable in tests.
  fixed: { cnonce?: string; nc?: number } = {},
): Promise<string> {
  const algorithm = challenge.algorithm.toUpperCase();
  const base = algorithm.replace(/-SESS$/, '');
  if (base !== 'MD5' && base !== 'SHA-256') throw new Error(`The server asks for Digest with ${challenge.algorithm}, which is not supported.`);
  if (base === 'SHA-256' && !globalThis.crypto?.subtle) throw new Error('Digest with SHA-256 needs a secure page (HTTPS or localhost).');
  const hash = async (text: string) => (base === 'MD5' ? md5(text) : sha256(text));
  const qop = challenge.qop.includes('auth') ? 'auth' : challenge.qop.length ? null : '';
  if (qop === null) throw new Error(`The server only offers Digest protection "${challenge.qop.join(', ')}", which is not supported.`);

  const cnonce = fixed.cnonce ?? [...crypto.getRandomValues(new Uint8Array(8))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const nc = (fixed.nc ?? 1).toString(16).padStart(8, '0');
  let ha1 = await hash(`${credentials.username}:${challenge.realm}:${credentials.password}`);
  if (algorithm.endsWith('-SESS')) ha1 = await hash(`${ha1}:${challenge.nonce}:${cnonce}`);
  const ha2 = await hash(`${request.method}:${request.uri}`);
  const response = qop ? await hash(`${ha1}:${challenge.nonce}:${nc}:${cnonce}:${qop}:${ha2}`) : await hash(`${ha1}:${challenge.nonce}:${ha2}`);

  const quote = (value: string) => `"${value.replace(/(["\\])/g, '\\$1')}"`;
  const parts = [`username=${quote(credentials.username)}`, `realm=${quote(challenge.realm)}`, `nonce=${quote(challenge.nonce)}`, `uri=${quote(request.uri)}`, `algorithm=${challenge.algorithm}`, `response="${response}"`];
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  if (challenge.opaque !== undefined) parts.push(`opaque=${quote(challenge.opaque)}`);
  return `Digest ${parts.join(', ')}`;
}
