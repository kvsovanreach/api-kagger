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
   * Who is asking. Operations they may not see (`x-internal`, `x-kagger-roles`) are removed from
   * the served document, with the schemas only those operations used. Give a function to decide
   * per request, for example from the signed-in user. Needs `spec`.
   */
  audience?: Audience | ((req: IncomingMessage) => Audience | Promise<Audience>);
}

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
