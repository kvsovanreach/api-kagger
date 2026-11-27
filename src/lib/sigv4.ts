/**
 * AWS Signature Version 4, for APIs behind API Gateway or other AWS services
 * that authenticate with IAM. Signing needs the exact request that will be
 * sent, so it happens just before sending rather than when the code sample is
 * built.
 */

export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface Signable {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

const encoder = new TextEncoder();
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text: string) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));

async function hmac(key: ArrayBuffer | Uint8Array, text: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(text));
}

/** RFC 3986 encoding as AWS wants it: everything but unreserved characters. */
const awsEncode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** "accessKey:secretKey" or "accessKey:secretKey:sessionToken", as typed into the Authorize dialog. */
export function parseAwsCredentials(text: string): AwsCredentials | null {
  const [accessKeyId, secretAccessKey, ...rest] = text.trim().split(':');
  if (!accessKeyId || !secretAccessKey) return null;
  return { accessKeyId, secretAccessKey, sessionToken: rest.length ? rest.join(':') : undefined };
}

/** Region and service from a standard AWS host name, e.g. abc.execute-api.eu-west-1.amazonaws.com. */
export function awsScope(host: string): { region: string; service: string } | null {
  const match = /(?:^|\.)([a-z0-9-]+)\.([a-z]{2}(?:-gov)?-[a-z]+-\d)\.amazonaws\.com(\.cn)?$/.exec(host) ?? null;
  if (match) return { service: match[1], region: match[2] };
  const global = /(?:^|\.)([a-z0-9-]+)\.amazonaws\.com$/.exec(host);
  return global ? { service: global[1], region: 'us-east-1' } : null;
}

/**
 * Returns the headers to add (`Authorization`, `X-Amz-Date`, and
 * `X-Amz-Security-Token` for temporary credentials) so that `request` is
 * signed. `now` is injectable for tests.
 */
export async function signAwsV4(
  request: Signable,
  credentials: AwsCredentials,
  scope: { region: string; service: string },
  now: Date = new Date(),
): Promise<Record<string, string>> {
  const url = new URL(request.url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const headers: Record<string, string> = { ...request.headers, host: url.host, 'x-amz-date': amzDate };
  if (credentials.sessionToken) headers['x-amz-security-token'] = credentials.sessionToken;

  const canonicalHeaders = Object.entries(headers)
    .map(([name, value]) => [name.toLowerCase(), value.trim().replace(/\s+/g, ' ')] as const)
    .filter(([name]) => name !== 'authorization')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const signedHeaders = canonicalHeaders.map(([name]) => name).join(';');
  const query = [...url.searchParams.entries()]
    .map(([k, v]) => [awsEncode(k), awsEncode(v)] as const)
    .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const path = url.pathname.split('/').map((segment) => awsEncode(decodeURIComponent(segment))).join('/') || '/';

  const canonicalRequest = [
    request.method.toUpperCase(),
    path,
    query,
    canonicalHeaders.map(([name, value]) => `${name}:${value}\n`).join(''),
    signedHeaders,
    await sha256(request.body ?? ''),
  ].join('\n');
  const credentialScope = `${date}/${scope.region}/${scope.service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, await sha256(canonicalRequest)].join('\n');

  let key = await hmac(encoder.encode(`AWS4${credentials.secretAccessKey}`), date);
  for (const part of [scope.region, scope.service, 'aws4_request']) key = await hmac(key, part);
  const signature = hex(await hmac(key, stringToSign));

  return {
    Authorization: `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'X-Amz-Date': amzDate,
    ...(credentials.sessionToken ? { 'X-Amz-Security-Token': credentials.sessionToken } : {}),
  };
}
