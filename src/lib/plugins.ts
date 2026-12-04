/**
 * Plugins: a small, deliberate set of places where the host page can add to
 * Kagger without forking it. A plugin is a plain object; each hook is given a
 * DOM element to fill, so it can be written with any framework or none.
 *
 *   Kagger.mount('#docs', { url, plugins: [{
 *     name: 'rate-limits',
 *     operation: (op, el) => { if (op.extensions['x-rate-limit']) el.textContent = `Limit: ${op.extensions['x-rate-limit']}`; },
 *   }] });
 */

/** What a plugin is told about an endpoint. */
export interface PluginOperation {
  operationId?: string;
  method: string;
  path: string;
  tags: string[];
  summary?: string;
  deprecated: boolean;
  /** The operation's vendor extensions (`x-…` fields), as written in the spec. */
  extensions: Record<string, unknown>;
}

/** What a plugin is told about a response the console received. */
export interface PluginResponse {
  status: number;
  /** The `Content-Type` header, parameters included. */
  contentType: string;
  /** The body as text; empty for images and other binary responses. */
  body: string;
  /** An object URL for the body, for images and other binary responses. */
  blobUrl?: string;
  headers: [string, string][];
  operation: PluginOperation;
}

/** A hook may return a function that undoes what it did; it runs when the element goes away. */
export type Cleanup = void | (() => void);

export interface KaggerPlugin {
  /** Used in error messages and as a class on the elements the plugin fills (`plugin-<name>`). */
  name: string;
  /**
   * Adds to an endpoint's documentation, below its description. Called once per endpoint as it
   * is rendered; leave the element empty to add nothing.
   */
  operation?: (operation: PluginOperation, element: HTMLElement) => Cleanup;
  /**
   * Shows a response your own way (a table for CSV, a map for GeoJSON, a player for audio).
   * `match` decides whether this plugin takes a response; the first plugin that does replaces
   * the default body view.
   */
  response?: {
    match: (response: PluginResponse) => boolean;
    render: (response: PluginResponse, element: HTMLElement) => Cleanup;
  };
  /**
   * Changes a request just before it is sent, after the `onRequest` option: for a signature or a
   * header of your own. Return the request to change it, nothing to leave it.
   */
  request?: (request: { method: string; url: string; headers: Record<string, string>; body?: string }) =>
    | { method: string; url: string; headers: Record<string, string>; body?: string }
    | void
    | Promise<{ method: string; url: string; headers: Record<string, string>; body?: string } | void>;
}

/** Plugins worth keeping: objects with a name. Anything else is reported once and dropped. */
export function usablePlugins(given: unknown): KaggerPlugin[] {
  if (!Array.isArray(given)) return [];
  return given.filter((plugin): plugin is KaggerPlugin => {
    const ok = Boolean(plugin) && typeof plugin === 'object' && typeof (plugin as KaggerPlugin).name === 'string' && (plugin as KaggerPlugin).name !== '';
    if (!ok) console.error('Kagger: a plugin must be an object with a name.', plugin);
    return ok;
  });
}
