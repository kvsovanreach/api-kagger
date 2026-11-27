/** Options accepted by `Kagger.mount()`. */
export interface KaggerOptions {
  /** URL of an OpenAPI document (JSON or YAML). */
  url?: string;
  /** The OpenAPI document itself, as an object or as JSON/YAML text. Takes precedence over `url`. */
  spec?: string | object;
  /** Colour theme. `auto` (the default) follows the visitor's saved choice, then their system setting. */
  theme?: 'light' | 'dark' | 'auto';
  /** Show the "Open spec" button so visitors can load other documents. Off by default. */
  allowOpenSpec?: boolean;
  /** Name shown in the top bar. Defaults to "Kagger". */
  title?: string;
  /**
   * URL of your logo, shown in the top bar. Pass `{ light, dark }` to use a
   * different image per theme.
   */
  logo?: string | { light?: string; dark?: string };
  /**
   * How your logo is shown. `replace` (the default) puts it in place of the
   * Kagger mark; `cobrand` keeps the Kagger mark and name and adds yours after a "×".
   */
  logoLayout?: 'replace' | 'cobrand';
  /**
   * Brand colour for buttons, links and highlights (any CSS colour). Pass
   * `{ light, dark }` to use a different shade per theme.
   */
  accentColor?: string | { light?: string; dark?: string };
  /**
   * Server selected on load: a URL or an index into the spec's `servers`. A URL
   * that the spec does not list is added to the server picker.
   */
  defaultServer?: string | number;
  /** Let visitors send requests from the page. Set to `false` for read-only docs. Default `true`. */
  tryIt?: boolean;
  /** Show the Schemas section listing the spec's named models. Default `true`. */
  schemas?: boolean;
  /**
   * Remember console inputs and a history of sent requests in the visitor's
   * browser (localStorage). Credentials and files are never stored. Default `true`.
   */
  persist?: boolean;
  /** Defaults for the OAuth 2 sign-in form in the Authorize dialog. */
  oauth?: {
    /** Client ID to pre-fill. */
    clientId?: string;
    /** Scopes ticked by default. When omitted, every scope the flow offers is ticked. */
    scopes?: string[];
  };
  /** @internal URL of a sample document offered in the "Open spec" dialog. */
  sampleUrl?: string;
}
