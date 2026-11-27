export declare const EXTERNAL_KEY: 'x-kagger-external';

export interface BundleIo {
  /** Loads the text of the document at an absolute URL. */
  fetchText: (url: string) => Promise<string>;
  /** Parses JSON or YAML text. */
  parse: (text: string) => unknown;
  /** Upper bound on external documents, as a safety net. Default 200. */
  maxDocuments?: number;
}

/**
 * Pulls every externally referenced document into `doc` (modified in place)
 * so that only local references remain.
 */
export declare function bundleExternalRefs(
  doc: unknown,
  baseUrl: string,
  io: BundleIo,
): Promise<{ documents: string[]; problems: string[] }>;
