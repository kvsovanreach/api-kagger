export interface KaggerAssetsOptions {
  /** The URL path the files are served under, and the folder in the build output. Default `/kagger`. */
  path?: string;
  /**
   * Serve and copy `kagger.linked.css` with the `fonts/` folder instead of `kagger.css` and
   * `kagger-khmer.css`, for a Content-Security-Policy without `font-src data:`.
   */
  linked?: boolean;
}

/**
 * Serves Kagger's built files (`kagger.js`, `kagger.css`, `kagger-khmer.css`, `kagger.svg`) from
 * the installed package while developing, and copies them, with the licence, into the build
 * output. Each file is checked against the package's SHA256SUMS first. Structurally a Vite
 * plugin; typed loosely so it does not depend on a Vite version.
 */
export function kaggerAssets(options?: KaggerAssetsOptions): {
  name: string;
  configResolved(config: any): void;
  configureServer(server: any): void;
  closeBundle(): void;
};
export default kaggerAssets;
