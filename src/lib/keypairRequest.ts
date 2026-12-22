import { dpopHeaders, signatureHeaders, type SigningKey } from './keypair';
import type { SecurityScheme } from './openapi';
import { bodyBytes, type BuiltRequest } from './request';

/**
 * Proves a request with a client's key pair, as its security scheme asks: by signing the request
 * (`signature`) or with a key-bound token and a proof (`dpop`). This is the last thing done to a
 * request before it is sent, since the signature covers the address and the body as they go out.
 */
export async function proveWithKeyPair(
  request: BuiltRequest,
  scheme: SecurityScheme,
  clientId: string,
  key: SigningKey,
  /** The server the request goes to: a token endpoint given as a path is taken on it. */
  serverUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<BuiltRequest> {
  const settings = scheme.keyPair!;
  // What is signed is what is sent: fix the address and the body now.
  const url = new URL(request.url, typeof location === 'undefined' ? undefined : location.href).href;
  const { body, contentType } = await bodyBytes(request);
  const headers = { ...request.headers };
  if (contentType) {
    for (const name of Object.keys(headers)) if (name.toLowerCase() === 'content-type') delete headers[name];
    headers['Content-Type'] = contentType;
  }
  const signable = { method: request.method, url, headers, body };

  let proof: Record<string, string>;
  if (settings.kind === 'signature') {
    proof = await signatureHeaders(signable, clientId, key, { validFor: settings.validFor, alsoSign: settings.alsoSign });
  } else {
    if (!settings.tokenUrl) throw new Error(`The spec does not say where "${scheme.key}" tokens are asked for. Add x-kagger-key-pair: { kind: dpop, tokenUrl: … } to the scheme.`);
    const tokenUrl = /^https?:\/\//i.test(settings.tokenUrl) ? settings.tokenUrl : `${new URL(serverUrl, url).href.replace(/\/+$/, '')}/${settings.tokenUrl.replace(/^\/+/, '')}`;
    proof = await dpopHeaders(signable, tokenUrl, clientId, key, settings.scope, fetcher);
  }
  return { ...request, url, headers: { ...headers, ...proof }, rawBody: body };
}

/** The key-pair scheme a request is using, with the client id entered for it; null when it uses none. */
export function keyPairSchemeFor(security: string[][], schemes: SecurityScheme[], auth: Record<string, string>): { scheme: SecurityScheme; clientId: string } | null {
  // The same choice buildRequest makes: the first alternative the visitor has full credentials for.
  const chosen = security.find((keys) => keys.every((key) => auth[key]?.trim()));
  const scheme = schemes.find((s) => s.keyPair && chosen?.includes(s.key));
  return scheme ? { scheme, clientId: auth[scheme.key].trim() } : null;
}
