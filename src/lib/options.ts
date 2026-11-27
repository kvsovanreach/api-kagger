/** Options accepted by `Kagger.mount()`. */
export interface KaggerOptions {
  /** URL of an OpenAPI document (JSON or YAML). */
  url?: string;
  /** The OpenAPI document itself, as an object or as JSON/YAML text. Takes precedence over `url`. */
  spec?: string | object;
  /**
   * URL of a GraphQL endpoint. Kagger asks it for its schema (an introspection
   * query) and documents its queries and mutations, which can then be sent
   * from the console.
   */
  graphql?: string;
  /**
   * Several APIs, or several versions of one, in a single site. A switcher in
   * the top bar chooses between them, and the choice is kept in the page URL
   * (`?api=<name>`). When given, `url` and `spec` are ignored.
   */
  specs?: { name: string; url?: string; spec?: string | object }[];
  /**
   * Guide pages shown before the endpoints (getting started, authentication,
   * errors…), written in Markdown. Give the text as `content`, or a `url` to
   * load it from.
   */
  pages?: { title: string; content?: string; url?: string }[];
  /**
   * Add a "Mock" environment that answers requests inside the browser from the
   * spec's examples, with no server involved. Useful for a static demo, or
   * before the API exists. `defaultServer: 'mock'` selects it on load.
   */
  mock?: boolean;
  /** Let visitors choose the interface language from the top bar. Their choice is remembered. */
  languageSwitcher?: boolean;
  /**
   * Interface language: `en` (default) or `km` (Khmer). The main navigation,
   * labels and buttons are translated; longer help text stays in English.
   */
  locale?: string;
  /**
   * Translations that replace or add to the built-in ones, keyed by the
   * English text: `{ 'Send request': 'Envoyer' }`. With a `locale` of your
   * own, this is how you supply another language.
   */
  messages?: Record<string, string>;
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
  /**
   * The previous version of this API, as a URL or a document. When given, the
   * introduction gains a "what changed" section comparing it with the current
   * spec, with breaking changes first. Give a list, newest first, to show a
   * changelog across several releases.
   */
  previous?: string | object | (string | object)[];
  /**
   * Show a "spec health" report in the introduction: missing descriptions,
   * undocumented responses and similar gaps. Meant for the people writing the
   * spec, so it is off by default.
   */
  lint?: boolean;
  /** Show the Schemas section listing the spec's named models. Default `true`. */
  schemas?: boolean;
  /**
   * Remember console inputs and a history of sent requests in the visitor's
   * browser (localStorage). Credentials and files are never stored. Default `true`.
   */
  persist?: boolean;
  /**
   * Which requests ask for confirmation before they are sent. By default only
   * `DELETE` does. Pass `false` to never ask.
   */
  confirmRequests?:
    | false
    | {
        /** Methods that always ask, e.g. `['DELETE', 'PUT']`. Default `['DELETE']`. */
        methods?: string[];
        /**
         * Servers where every request that can change data (anything but GET,
         * HEAD and OPTIONS) asks first. Each entry is matched against the
         * environment's name and URL, ignoring case: `['production', 'api.acme.com']`.
         */
        servers?: string[];
      };
  /**
   * Called with each request just before it is sent, to adjust or sign it
   * (HMAC signatures, custom headers, request ids). Return the request to
   * send; returning nothing sends it unchanged. May be async.
   */
  onRequest?: (request: { method: string; url: string; headers: Record<string, string>; body?: string }) =>
    | { method: string; url: string; headers: Record<string, string>; body?: string }
    | void
    | Promise<{ method: string; url: string; headers: Record<string, string>; body?: string } | void>;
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
