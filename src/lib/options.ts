import type { KaggerPlugin } from './plugins';
import type { LoginOptions } from './login';
import type { LintConfig } from './lint';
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
   * Brand colour for buttons, links and highlights (any CSS colour). On the dark theme it is
   * lightened for you; pass `{ light, dark }` to choose the dark shade yourself.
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
   * spec, so it is off by default. Pass a config instead of `true` to choose
   * a preset, change severities or add rules of your own.
   */
  lint?: boolean | LintConfig;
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
   * Ask "Was this helpful?" under each endpoint. Give a URL to receive the
   * answers as a JSON POST, or a function to handle them yourself.
   */
  feedback?:
    | string
    | ((feedback: { operationId?: string; method: string; path: string; helpful: boolean; comment: string; api: string; version: string; page: string }) => void | Promise<void>);
  /**
   * Template for an "Edit" link on each endpoint, e.g. to its source file:
   * `https://github.com/acme/api/search?q={operationId}`. `{operationId}`,
   * `{method}`, `{path}` and `{tag}` are filled in.
   */
  editUrl?: string;
  /**
   * Called when something happens in the page: `spec-loaded`, `navigate`,
   * `search`, `console-open`, `request`, `auth-saved`, `feedback`. The same
   * events are dispatched on `window` as `kagger:event`. Details never include
   * credentials or request and response bodies.
   */
  onEvent?: (name: string, detail: Record<string, unknown>) => void;
  /**
   * Which role-restricted endpoints to show. An endpoint marked
   * `x-kagger-roles: [admin]` in the spec appears only when this list shares
   * a role with it. This tidies the page; it does not protect anything, since
   * the spec itself is still downloaded.
   */
  roles?: string[];
  /** Show endpoints marked `x-internal: true`. They are hidden by default. */
  showInternal?: boolean;
  /** Font for the interface, as a CSS `font-family` value. The font itself is yours to load. */
  font?: string;
  /** Font for code, as a CSS `font-family` value. */
  monoFont?: string;
  /** Corner radius in pixels for panels and controls. Default 4. */
  radius?: number;
  /** `compact` tightens spacing and type for dense references. Default `comfortable`. */
  density?: 'comfortable' | 'compact';
  /** Links shown in the top bar, e.g. to a status page or support. */
  links?: { label: string; href: string }[];
  /** Text shown at the bottom of the page, in Markdown. */
  footer?: string;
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
  /**
   * Additions of your own: content under each endpoint, your own view of a response, or a last
   * change to each request. See "Plugins" in the README.
   */
  plugins?: KaggerPlugin[];
  /**
   * Run inside another application instead of owning the page. Kagger then scrolls inside its
   * own box (give the mount element a height), never touches the address bar or the page title,
   * follows its container's width for its responsive layout, and keeps its dialogs and keyboard
   * shortcuts to itself. Section changes are reported as `navigate` and `section` events.
   */
  embedded?: boolean;
  /** Embedded only: the section to show, e.g. `op-listpets`. Change it to move Kagger from your own router. */
  section?: string;
  /**
   * Sent with the request for `url` (and for files it references on the same origin). Use
   * `credentials: 'include'` when the spec is served to a signed-in session by cookie, or
   * `headers` for a token of your own.
   */
  request?: { credentials?: RequestCredentials; headers?: Record<string, string> };
  /**
   * Fetch the spec yourself. Called with `url` (or the chosen entry of `specs`); return the
   * document as an object or as JSON or YAML text. Use it when the spec sits inside another
   * response, or needs a request Kagger cannot make. Throw to show an error; give the error a
   * `status` to pass it on to `onError`.
   */
  loadSpec?: (url: string) => Promise<string | object> | string | object;
  /**
   * Called when the spec cannot be loaded, before Kagger shows its own message. `status` is the
   * HTTP status when the server answered (401 and 403 are the cue to send the visitor to your
   * sign-in). Return a string to show that instead of the default message.
   */
  onError?: (error: { message: string; status?: number; url?: string }) => string | void;
  /**
   * Show which version of Kagger is running, at the foot of the sidebar. Default `true`. The
   * version is always on the root element as `data-kagger-version` and in `Kagger.version`.
   */
  showVersion?: boolean;
  /**
   * What endpoints are called in the sidebar: `'summary'` (the default), `'path'`, or `'both'`
   * (the summary with the path beneath). Specs generated from code often have summaries made
   * from function names ("Me", "Put Document"), where the path says more.
   */
  navLabels?: 'summary' | 'path' | 'both';
  /**
   * Let visitors sign in to the docs through an OpenID Connect provider. Their roles decide
   * which endpoints are shown, and their token is sent when the spec is fetched from the page's
   * own origin, so the server can filter it. See "Signing in to the docs" in the README.
   */
  login?: LoginOptions;
  /**
   * Where the Khmer half of the typeface (kagger-khmer.css) is loaded from when a page shows
   * Khmer text. By default it is looked for beside kagger.css. `false` never loads it.
   */
  khmerFontUrl?: string | false;
  /** @internal URL of a sample document offered in the "Open spec" dialog. */
  sampleUrl?: string;
}
