import type { KaggerOptions } from '../../dist/types/kagger';

export interface KaggerNestOptions extends Omit<KaggerOptions, 'spec' | 'url'> {
  /** Load `kagger.js` and `kagger.css` from this URL instead of serving the bundled copies. */
  assetsUrl?: string;
  /** The page's `<title>`. Defaults to the document's title. */
  pageTitle?: string;
}

/** The parts of a Nest application that Kagger uses. */
export interface NestApplicationLike {
  getHttpAdapter(): unknown;
}

export declare const KaggerModule: {
  /**
   * Serves the API reference at `path`, with the document at `<path>/openapi.json`.
   * Call it where you would call `SwaggerModule.setup()`, before `app.listen()`.
   */
  setup(
    path: string,
    app: NestApplicationLike,
    document: object | string | (() => object | string),
    options?: KaggerNestOptions,
  ): void;
};
export default KaggerModule;
