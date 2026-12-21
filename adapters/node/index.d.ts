import type { IncomingMessage, ServerResponse } from 'node:http';
import type { KaggerOptions } from '../../dist/types/kagger';

export interface KaggerMiddlewareOptions extends Omit<KaggerOptions, 'spec'> {
  /**
   * The OpenAPI document, or a function returning it or a promise for it
   * (called per request, so it can be generated lazily). Served at
   * `<mount>/openapi.json`.
   */
  spec?: object | string | ((req: IncomingMessage) => object | string | Promise<object | string>);
  /** Where the docs live when used with plain `http` (Express and Connect set this themselves). */
  basePath?: string;
  /** Load `kagger.js` and `kagger.css` from this URL instead of serving the bundled copies. */
  assetsUrl?: string;
  /** The page's `<title>`. Defaults to "API reference". */
  pageTitle?: string;
  /**
   * `'linked'` serves the typeface as font files instead of `data:` URLs inside the stylesheet,
   * for pages whose Content-Security-Policy does not allow `font-src data:`.
   */
  fonts?: 'embedded' | 'linked';
  /** The page's icon: a URL, or `false` for none. Defaults to the Kagger mark. */
  favicon?: string | false;
  /**
   * By default only pages on the same origin may show the docs in a frame, which keeps another
   * site from steering a visitor's clicks onto the console. Pass the origins that may
   * (`'https://portal.example.com'`), or `true` to send no restriction.
   */
  allowFraming?: boolean | string;
  /**
   * Check the visitor's access token before the document is served: its signature against the
   * identity provider's keys, its issuer, its expiry and, when given, its audience. Without a
   * valid token the document answers 401. `true` uses `login.issuer`. The verified token is on
   * `req.kagger` (`{ claims, roles }`) for `spec` and `audience`, and when no `audience` is
   * given the token's roles are used. Needs `spec`.
   */
  verify?: boolean | VerifyOptions;
  /**
   * Who is asking. Operations they may not see (`x-internal`, `x-kagger-roles`) are removed from
   * the served document, with the schemas only those operations used. Give a function to decide
   * per request, for example from the signed-in user. Needs `spec`.
   */
  audience?: Audience | ((req: IncomingMessage) => Audience | Promise<Audience>);
}

export interface VerifyOptions {
  /** The provider's issuer. Defaults to `login.issuer`. */
  issuer?: string;
  /** Where the provider's keys are, when it has no discovery document. */
  jwksUri?: string;
  /**
   * Accept only tokens whose `aud` (or `azp`) is this, or one of these. In the `verify` option it
   * defaults to `login.clientId`, so a token issued for another application is refused; pass
   * `null` to accept any token from the issuer.
   */
  audience?: string | string[] | null;
  /** Used to find client roles. Defaults to `login.clientId`. */
  clientId?: string;
  /** Dot path(s) to the roles in the token, instead of the usual places. */
  rolesClaim?: string | string[];
  /** Seconds of clock difference to allow. Default 30. */
  clockTolerance?: number;
  /** Signature algorithms to accept. Default: RS*, PS* and ES*; never `none` or HMAC. */
  algorithms?: string[];
}

/** Who a verified token belongs to. */
export interface Verified {
  claims: Record<string, unknown>;
  roles: string[];
}

/** Why a token was refused; `status` is the HTTP status to answer with. */
export class TokenError extends Error {
  status: number;
}

/** Makes a function that checks a token (or an `Authorization` header) against an identity provider. */
export function createTokenVerifier(options: VerifyOptions & { issuer: string }): (token: string | undefined) => Promise<Verified>;

export interface Audience {
  /** Roles this visitor has; operations restricted with `x-kagger-roles` need one of them. */
  roles?: string[];
  /** Keep operations marked `x-internal: true`. Default false. */
  showInternal?: boolean;
}

/**
 * Returns a copy of an OpenAPI document without the operations this audience may not see, and
 * without the components and tags only those operations used.
 */
export function filterSpec<T extends object>(document: T, audience?: Audience): T;

export type KaggerMiddleware = (req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void) => void;

/** Creates Express/Connect middleware (also usable as a plain `http` handler) that serves the API reference. */
export function kagger(options: KaggerMiddlewareOptions): KaggerMiddleware;
export default kagger;

/** Builds the HTML page that loads Kagger and mounts it with `options`. */
export function renderHtml(page?: {
  assetsUrl?: string;
  pageTitle?: string;
  options?: KaggerOptions;
  /** Embed the bundle in the page instead of linking to it. */
  inline?: { js: string; css: string };
  fonts?: 'embedded' | 'linked';
  favicon?: string | false;
  /** Mount with an inline script instead of a `data-kagger` attribute. More compact for a spec inlined in the page; refused by a strict Content-Security-Policy. */
  inlineScript?: boolean;
}): string;
