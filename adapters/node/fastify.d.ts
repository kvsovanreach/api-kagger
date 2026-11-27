import type { KaggerOptions } from '../../dist/types/kagger';

export interface KaggerFastifyOptions extends Omit<KaggerOptions, 'spec'> {
  /** Where the docs are served, within the scope the plugin is registered in. Default `/docs`. */
  routePrefix?: string;
  /** The OpenAPI document, or a function returning it (or a promise for it), e.g. `() => app.swagger()`. */
  spec?: object | string | ((request: unknown) => object | string | Promise<object | string>);
  /** Load `kagger.js` and `kagger.css` from this URL instead of serving the bundled copies. */
  assetsUrl?: string;
  /** The page's `<title>`. */
  pageTitle?: string;
}

/** Fastify plugin that serves the API reference. */
declare function kaggerFastify(instance: unknown, options: KaggerFastifyOptions, done: (err?: Error) => void): void;
export { kaggerFastify };
export default kaggerFastify;
