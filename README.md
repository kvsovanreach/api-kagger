<div align="center">

<a href="https://github.com/kvsovanreach/api-kagger">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg" />
    <img src="assets/logo-light.svg" alt="Kagger" height="72" />
  </picture>
</a>

### API reference docs people enjoy using

A drop-in alternative to Swagger UI: a cleaner reference, a real request console,<br />
and one line to add it to your backend.

<p>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-1b2559" /></a>
  <img alt="OpenAPI 3.0 and 3.1" src="https://img.shields.io/badge/OpenAPI-3.0%20%7C%203.1-6ba539?logo=openapiinitiative&logoColor=white" />
  <img alt="Swagger 2.0" src="https://img.shields.io/badge/Swagger-2.0-85ea2d?logo=swagger&logoColor=black" />
  <img alt="WCAG 2.1 AA" src="https://img.shields.io/badge/WCAG-2.1%20AA-0b7285" />
  <img alt="No runtime dependencies in the browser bundle" src="https://img.shields.io/badge/bundle-single%20script-16161d" />
</p>

<p>
  <img alt="React" src="https://img.shields.io/badge/React-20232a?style=for-the-badge&logo=react&logoColor=61dafb" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178c6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646cff?style=for-the-badge&logo=vite&logoColor=white" />
  <img alt="Vitest" src="https://img.shields.io/badge/Vitest-6e9f18?style=for-the-badge&logo=vitest&logoColor=white" />
  <img alt="Playwright" src="https://img.shields.io/badge/Playwright-2ead33?style=for-the-badge&logo=playwright&logoColor=white" />
  <img alt="axe-core" src="https://img.shields.io/badge/axe--core-663399?style=for-the-badge&logo=axecore&logoColor=white" />
</p>

<p>
  <img alt="Express" src="https://img.shields.io/badge/Express-000000?style=for-the-badge&logo=express&logoColor=white" />
  <img alt="Fastify" src="https://img.shields.io/badge/Fastify-000000?style=for-the-badge&logo=fastify&logoColor=white" />
  <img alt="NestJS" src="https://img.shields.io/badge/NestJS-e0234e?style=for-the-badge&logo=nestjs&logoColor=white" />
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white" />
  <img alt="Flask" src="https://img.shields.io/badge/Flask-3babc3?style=for-the-badge&logo=flask&logoColor=white" />
  <img alt="Django" src="https://img.shields.io/badge/Django-092e20?style=for-the-badge&logo=django&logoColor=white" />
  <img alt="Spring Boot" src="https://img.shields.io/badge/Spring%20Boot-6db33f?style=for-the-badge&logo=springboot&logoColor=white" />
  <img alt="Go" src="https://img.shields.io/badge/Go-00add8?style=for-the-badge&logo=go&logoColor=white" />
  <img alt="Laravel" src="https://img.shields.io/badge/Laravel-ff2d20?style=for-the-badge&logo=laravel&logoColor=white" />
  <img alt=".NET" src="https://img.shields.io/badge/ASP.NET%20Core-512bd4?style=for-the-badge&logo=dotnet&logoColor=white" />
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-5fa04e?style=for-the-badge&logo=nodedotjs&logoColor=white" />
</p>

[Features](#features) ·
[Quick start](#quick-start) ·
[Options](#options) ·
[Command line](#command-line) ·
[Framework adapters](#framework-adapters) ·
[Development](#development)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png" />
  <img src="docs/screenshot-light.png" alt="Kagger showing an endpoint with its documentation, request console and code sample" width="920" />
</picture>

</div>

<br />

**Short on time?** [Embedding Kagger in an existing application](docs/embedding.md) is one page:
files, mounting, branding, a spec behind your sign-in, and your Content-Security-Policy.
Coming from Swagger UI? See [Moving from Swagger UI to Kagger](docs/migrating-from-swagger-ui.md).

## Why Kagger

Swagger UI does the job, but it is hard to read and harder to like. Kagger keeps what makes it
useful, a reference generated from your OpenAPI document with a console to send real requests, and
rebuilds the experience around it: a three-pane layout that reads like a document rather than a
stack of cards, code samples that follow what you type, search that reaches into fields and
descriptions, and a console that remembers your work.

It reads the specs you already have (OpenAPI 3.0, 3.1 and Swagger 2.0, including ones split across
files, plus GraphQL and AsyncAPI) and mounts with a line or two in Express, Fastify, NestJS, FastAPI, Flask, Django, Spring
Boot, Go, Laravel and ASP.NET Core.

## Features

**Reference**

- Three-pane layout: endpoints grouped by tag, documentation, and a sticky request/response panel.
- Schemas with nested fields, `oneOf`/`anyOf` variants, constraints and named examples.
- A Schemas section for every named model, linked from the fields that use it.
- Webhooks and callbacks, documented alongside the endpoints that register them.
- Full-text search (<kbd>⌘K</kbd> / <kbd>Ctrl K</kbd>) across endpoints, parameters, fields and schemas.
- Copyable deep links to every endpoint, group and schema.
- Your own code samples from the spec (`x-codeSamples`, for example SDK calls) shown ahead of the
  generated ones.
- A "what changed" section comparing the spec with its previous version, breaking changes first.

**Console**

- Send requests from the page, with forms for parameters, JSON, form and file bodies.
- Its own controls instead of the browser's: selects you can type to search, a file picker with
  drag and drop, and a calendar for `date` and `date-time` fields.
- A JSON body editor with syntax highlighting, a live check against the schema, and property-name
  completion (as you type a name, or <kbd>Ctrl Space</kbd>).
- [Asks before anything that cannot be undone](#confirmation-prompts), such as sending a DELETE.
- Image previews and downloads for binary responses.
- Streaming responses (Server-Sent Events, line-delimited JSON) shown as they arrive, with Stop.
- [WebSocket channels](#websocket-channels) from AsyncAPI documents: connect, send and watch messages.
- Response validation: each live response is checked against the documented status, content type
  and schema, and the differences are listed.
- Authorize with API keys (header, query or cookie), bearer, basic and
  [digest](#other-schemes) auth, [key pairs](#key-pair-credentials) (signed requests, or DPoP
  tokens), AWS Signature V4, OpenID Connect, or OAuth 2 (authorization code
  with PKCE, device code, implicit, client credentials and password flows), with automatic token
  renewal and an `onRequest` hook for custom signing.
- Environments: the spec's servers (with editable server variables) plus your own base URLs, each
  with its own credentials.
- Request chaining: save a value from a response as a variable and write `{{name}}` in any later
  request or credential. A variable can be kept up to date from every response of an endpoint.
- Remembers what you typed and keeps a history of sent requests, in your browser only.
- Run saved requests in order with checks, in the page or as `kagger run` in CI.
- Collections: save requests by name, export them to a file, and import from a Kagger export, a
  Postman collection (v2) or pasted cURL commands. Imports are matched to endpoints by method and path.
- Code samples in cURL, JavaScript, Python, Go, Java, PHP, Ruby and C#, plus "Copy as cURL" for the
  request that was actually sent.

**For the people who write the spec**

- [Lint](#linting) for documentation quality, with presets, rules of your own and line numbers.
- [`kagger verify`](#checking-a-server-against-its-spec) calls a running server and reports where
  it has drifted from the spec.
- A [VS Code extension](#vs-code) with a live preview and the lint findings underlined as you type.
- ["Was this helpful?"](#options) on every endpoint, edit links, and [usage events](#events) for
  your analytics.
- [Hide endpoints](#hiding-endpoints) that are internal or meant for certain roles, in the page
  or by removing them from the spec that is served.
- [A sign-in for the docs themselves](#signing-in-to-the-docs), through your OpenID Connect
  provider.
- A [GitHub Action](#github-action) for lint, diff and verify in pull requests.
- [Plugins](#plugins) for content under an endpoint, response viewers and request changes.

**Fits into your application**

- [React and Vue components](#react-and-vue), and an [embedded mode](#inside-another-application)
  that leaves your router and layout alone.
- Works under a strict [Content-Security-Policy](#content-security-policy).
- Adapters for Node, Python, Ruby, Go, Spring Boot, Laravel, plain PHP and ASP.NET Core, each
  tested, with [token verification](#signing-in-to-the-docs) built into the Node and Python ones.

**Everything else**

- Light and dark themes, including the code panels.
- Works on phones and tablets: the sidebar becomes a drawer, the top bar's secondary controls move
  into a menu, dialogs become sheets, and controls are sized for a finger.
- Print or save as PDF: a clean one-column document with every endpoint and schema, no console.
- [Your branding](#branding): title, accent colour, and your logo in place of or beside Kagger's.
- Lazy rendering: a 600-endpoint spec is usable in a fraction of a second, and a 6,000-endpoint
  one (4 MB) in about three.
- Accessible: [keyboard operable](#keyboard) throughout, labelled for screen readers, WCAG AA
  contrast in both themes.
- Set in [Khmer Digital](#credits), so Latin and Khmer text share one typeface, with a Khmer
  interface available (`locale: 'km'`) and your own translations through `messages`.

## Quick start

```sh
npm install api-kagger
```

On a Node backend that is all it takes: mount it where you want the docs, and it serves the page
and its files itself (see [Framework adapters](#framework-adapters) for the other stacks).

```js
const { kagger } = require('api-kagger/express');
app.use('/docs', kagger({ url: '/openapi.json' }));
```

To place the files yourself instead, copy them out of the package into a folder your application
serves:

```sh
npx kagger copy-assets public/kagger   # kagger.js, kagger.css, kagger-khmer.css, kagger.svg, LICENSE
```

Every file is checked against the package's `SHA256SUMS` first, and nothing is written if one is
missing or altered. Run it again after upgrading `api-kagger` (a build script is a good place).
`--linked` copies `kagger.linked.css` and the `fonts/` folder in place of the two stylesheets.

With Vite, a plugin does the same without a copy in your repository: it serves the files from the
package while you develop and puts them in the build.

```js
// vite.config.js
import { kaggerAssets } from 'api-kagger/vite';

export default { plugins: [kaggerAssets()] };   // at /kagger; kaggerAssets({ path: '/static/kagger', linked: true })
```

The files are also exported by name, for a bundler or a copy step of your own:
`api-kagger/kagger.js`, `api-kagger/kagger.css`, `api-kagger/kagger-khmer.css`,
`api-kagger/kagger.linked.css`, `api-kagger/kagger.svg`, `api-kagger/fonts/*`,
`api-kagger/SHA256SUMS`, and anything else in the folder as `api-kagger/dist/lib/*` (for example
`require.resolve('api-kagger/kagger.js')`). From a checkout, `npm install && npm run build` writes
them to `dist/lib/`.

**The three files belong in one folder.** A page links `kagger.js` and `kagger.css` itself, and
`kagger.js` adds `kagger-khmer.css` on its own, from the folder `kagger.css` (or `kagger.js`) was
loaded from, the first time Khmer text is on the page: in the interface language, your options or
the spec. A page that never shows Khmer never asks for it. If the file is missing, the request
fails quietly and Khmer falls back to a system font; `khmerFontUrl` points somewhere else, and
`khmerFontUrl: false` turns the request off. Each file starts with the version it is,
`Kagger.version` reports it at run time, and the page shows it at the foot of the sidebar;
`dist/lib/SHA256SUMS` lists checksums. Then mount Kagger on a page:

```html
<link rel="stylesheet" href="/kagger.css" />
<div id="docs"></div>
<script src="/kagger.js"></script>
<script>
  Kagger.mount('#docs', { url: '/openapi.json' });
</script>
```

With a bundler, import it instead:

```js
import { mount } from 'api-kagger';
import 'api-kagger/kagger.css';

mount('#docs', { url: '/openapi.json' });
```

Kagger is a full-page experience: it scrolls with the window and uses the URL hash for deep links,
so give it a dedicated page. `mount()` returns `{ update(options), unmount() }`.

The standalone app (`npm run dev`, or `dist/app` after a build) takes its spec and branding from the
URL: `?spec=<url>`, `?logo=<url>` and `?logoLayout=cobrand`. For a build of your own, set
`VITE_KAGGER_LOGO` and `VITE_KAGGER_LOGO_LAYOUT` in a `.env.local` file instead.

To try it without writing anything, run `npm run dev`. It opens a sample API with a mock server
behind it, so the console works straight away.

## Options

| Option          | Type                          | Default  | What it does                                                     |
| --------------- | ----------------------------- | -------- | ---------------------------------------------------------------- |
| `url`           | `string`                      |          | URL of an OpenAPI document (JSON or YAML).                       |
| `graphql`       | `string`                      |          | URL of a GraphQL endpoint to introspect and document.            |
| `spec`          | `object \| string`            |          | The document itself. Takes precedence over `url`.                |
| `specs`         | `{ name, url? , spec? }[]`    |          | Several APIs or versions in one site, with a switcher. Replaces `url`/`spec`. |
| `pages`         | `{ title, content?, url? }[]` |          | Markdown guide pages shown before the endpoints.                 |
| `theme`         | `'light' \| 'dark' \| 'auto'` | `'auto'` | `auto` follows the visitor's saved choice, then their system.    |
| `mock`          | `boolean`                     | `false`  | Add an environment that answers from the spec inside the browser. |
| `languageSwitcher` | `boolean`                  | `false`  | Let visitors pick the interface language from the top bar.       |
| `locale`        | `string`                      | `'en'`   | Interface language: `en` or `km` (Khmer), or your own with `messages`. |
| `messages`      | `Record<string, string>`      |          | Translations keyed by the English text, to override or add strings. |
| `title`         | `string`                      | `Kagger` | Name shown in the top bar.                                       |
| `logo`          | `string \| { light, dark }`   |          | URL of your logo, optionally one per theme.                      |
| `logoLayout`    | `'replace' \| 'cobrand'`      | `'replace'` | `replace` swaps the Kagger mark for your logo; `cobrand` keeps "Kagger" and adds "× yours". |
| `accentColor`   | `string \| { light, dark }`   |          | Brand colour for buttons, links and highlights. One colour is lightened automatically for the dark theme. |
| `defaultServer` | `string \| number`            | `0`      | Server selected on load: a URL or an index into `servers`.       |
| `tryIt`         | `boolean`                     | `true`   | Set to `false` for read-only docs with no request console.       |
| `schemas`       | `boolean`                     | `true`   | Show the Schemas section listing the spec's named models.        |
| `lint`          | `boolean \| object`                     | `false`  | Show a spec health report in the introduction, for spec authors. |
| `previous`      | `string \| object`            |          | The previous version of the spec (URL or document), to show what changed. |
| `persist`       | `boolean`                     | `true`   | Remember console inputs and request history in the browser.      |
| `oauth`         | `{ clientId?, scopes? }`      |          | Defaults for the OAuth 2 sign-in form.                           |
| `login`         | `{ issuer, clientId, … }`     |          | Let visitors sign in to the docs; see [Signing in to the docs](#signing-in-to-the-docs). |
| `plugins`       | `KaggerPlugin[]`              |          | Additions of your own; see [Plugins](#plugins).                  |
| `embedded`      | `boolean`                     | `false`  | Run inside another application's page; see [Inside another application](#inside-another-application). |
| `section`       | `string`                      |          | Embedded only: the section to show, such as `op-listpets`. |
| `request`       | `{ credentials?, headers? }`  |          | Sent with the request for `url`: `credentials: 'include'` for a cookie session, or headers of your own. |
| `loadSpec`      | `(url) => spec`               |          | Fetch the spec yourself and return it (object or text); for a spec inside another response. |
| `onError`       | `({ message, status, url }) => string \| void` | | Called when the spec cannot be loaded. Return a string to show instead. |
| `showVersion`   | `boolean`                     | `true`   | Show which version of Kagger is running, at the foot of the sidebar. |
| `navLabels`     | `'summary' \| 'path' \| 'both'` | `'summary'` | What endpoints are called in the sidebar. `'both'` puts the path under the summary, which helps with specs generated from code (FastAPI, Spring), whose summaries come from function names. |
| `khmerFontUrl`  | `string \| false`             |          | Where `kagger-khmer.css` is fetched from when Khmer text appears. Default: beside `kagger.css`. `false` never fetches it. |
| `feedback`      | `string \| function`          |          | Ask "Was this helpful?" on each endpoint; a URL to POST to, or a handler. |
| `editUrl`       | `string`                      |          | Template for an "Edit this endpoint" link: `{operationId}`, `{method}`, `{path}`, `{tag}`. |
| `onEvent`       | `(name, detail) => void`      |          | Receive usage events; see [Events](#events).                     |
| `roles`         | `string[]`                    |          | Show endpoints restricted with `x-kagger-roles` to these roles.  |
| `showInternal`  | `boolean`                     | `false`  | Show endpoints marked `x-internal: true`.                        |
| `font`, `monoFont` | `string`                   |          | CSS `font-family` for the interface and for code.                |
| `radius`        | `number`                      | `4`      | Corner radius in pixels.                                         |
| `density`       | `'comfortable' \| 'compact'`  | `'comfortable'` | `compact` tightens spacing for long references.           |
| `links`         | `{ label, href }[]`           |          | Links in the top bar.                                            |
| `footer`        | `string`                      |          | Markdown shown at the bottom of the page.                        |
| `onRequest`     | `(request) => request`        |          | Adjust or sign each request just before it is sent. May be async. |
| `confirmRequests` | `false \| { methods?, servers? }` | DELETE asks | Which requests ask before sending; see [Confirmation prompts](#confirmation-prompts). |
| `allowOpenSpec` | `boolean`                     | `false`  | Show an "Open spec" button so visitors can load other documents. |

### Several APIs, and guide pages

```js
Kagger.mount('#docs', {
  specs: [
    { name: 'v2 (current)', url: '/openapi-v2.json' },
    { name: 'v1', url: '/openapi-v1.json' },
  ],
  pages: [
    { title: 'Getting started', url: '/docs/getting-started.md' },
    { title: 'Errors', content: '| Code | Meaning |\n| --- | --- |\n| `429` | Slow down |' },
  ],
});
```

The switcher sits in the top bar and keeps the choice in the page URL (`?api=v1`), so links can
point at a specific version. Saved inputs, history and credentials are kept separately per API.
Guide pages are listed in the sidebar under "Guides", included in search, and support headings,
lists, links, code, tables, block quotes and rules. A line reading `@try operationId` becomes a card
for that endpoint with a button that opens its console, so a guide can walk through real requests.

On the command line, `kagger build v1.yaml v2.yaml --page guide.md` does the same.

### Language

`locale: 'km'` shows the interface in Khmer: navigation, section labels, the console, dialogs,
confirmation prompts and the response and body checks. The individual findings of the spec health
report, the version comparison and field-level validation details are still English. The Khmer text was written without review by a native-speaking editor, so correct it
freely with `messages`, which also lets you add a language of your own:

```js
Kagger.mount('#docs', {
  url: '/openapi.json',
  locale: 'fr',
  messages: { 'Try it': 'Essayer', 'Send request': 'Envoyer la requête', Search: 'Rechercher' },
});
```

Anything without a translation stays in English. The full list of keys is in
[`src/lib/i18n.ts`](src/lib/i18n.ts). The standalone app takes `?lang=km`.

### Branding

```js
Kagger.mount('#docs', {
  url: '/openapi.json',
  title: 'Acme API',
  accentColor: { light: '#b4232c', dark: '#ff9aa2' },
  logo: { light: '/acme-dark-ink.svg', dark: '/acme-white.svg' },
  logoLayout: 'cobrand',
});
```

- `logo` alone replaces the Kagger mark with yours. It is shown up to 24px tall and 120px wide.
- `logoLayout: 'cobrand'` keeps the Kagger mark and name and adds yours after a "×".
- `accentColor` recolours buttons, links, the active navigation marker and focus rings. Hover and
  tint shades are derived from it, so pick a colour with enough contrast against the page.

### Key-pair credentials

Some APIs take no secret at all: a system proves itself with a private key it never sends. Kagger
supports the two usual forms, in the console and on the command line.

| Scheme in the spec | What Kagger does |
| --- | --- |
| `type: apiKey`, `in: header`, `name: Signature` | **Signs every request** (HTTP Message Signatures, RFC 9421): `Signature-Input` and `Signature`, plus `Content-Digest` (RFC 9530) when there is a body. No token. |
| `type: http`, `scheme: DPoP` | **A key-bound token with a proof per request**: asks the token endpoint for a short-lived token with a signed statement (`private_key_jwt`, RFC 7523), then sends `Authorization: DPoP <token>` with a fresh `DPoP` proof (RFC 9449) each time. |

In the Authorize dialog, enter the client id (the key id) and paste or choose the private key:
PKCS#8 PEM (`-----BEGIN PRIVATE KEY-----`) or a JWK. EC P-256, EC P-384, Ed25519 and RSA keys are
recognised, and the algorithm follows the key (`ecdsa-p256-sha256`, `ecdsa-p384-sha384`, `ed25519`,
`rsa-pss-sha512`; in tokens `ES256`, `ES384`, `EdDSA`, `PS256`).

- **What is signed.** The method and the full address, query included; with a body, also its
  content type and digest. A multipart upload is assembled by Kagger so that the bytes sent are
  the bytes that were digested. Each signature has a new nonce and is valid for two minutes.
- **Where the key lives.** It is imported as a key the page cannot read back and kept in memory
  only. It is never written to storage, so it has to be added again after a reload.
- **Code samples show the shape only.** A signature cannot be written down ahead of time, so the
  generated samples carry placeholder headers and open with a comment saying they will not run as
  shown. For runnable client code, add your own with `x-codeSamples`; they are shown first.
- **Where it works.** On `https://` or `localhost`: browsers offer Web Crypto nowhere else.
- **Which address is signed.** The server selected in the page, as the spec lists it. If the API
  is reached under another name than the one it publishes, signatures will not verify.

A scheme that does not look like either row can say so, and adjust the details:

```yaml
components:
  securitySchemes:
    clientKey:
      type: apiKey
      in: header
      name: Signature
      x-kagger-key-pair:
        kind: signature            # or: dpop
        validFor: 60               # signature: seconds it is valid for (default 120)
        alsoSign: [x-tenant]       # signature: more headers to sign
        # tokenUrl: /v1/oauth/token   # dpop: where tokens are asked for (default: the spec's …/token path)
        # scope: submit read          # dpop: scopes to ask for
```

From the command line, give the client id and the key file:

```sh
kagger verify openapi.yaml --auth Signature=occ_client --key Signature=client.key
kagger run openapi.yaml requests.json --auth Token=occ_client --key Token=client.key
```

Use a key made for testing here, with the scopes a test needs: a production system's private key
belongs on that system's server, not in a browser tab.

### Other schemes

- **HTTP Digest.** Enter `username:password`. The console answers the server's challenge and sends
  the request again; the password itself never travels. A server on another origin must list
  `WWW-Authenticate` in `Access-Control-Expose-Headers`, or the browser hides the challenge.
- **API keys in a cookie** (and `in: cookie` parameters). When the API is on the same site as the
  docs, the cookie is set and sent. A browser does not let a page set cookies for another site, so
  there the cookie the browser already holds for the API is sent instead, which needs the API to
  allow credentialed cross-origin requests.
- **AWS Signature V4**: see [Request signing](#request-signing).

### OAuth 2

For `oauth2` security schemes the Authorize dialog can fetch a token itself. Authorization code
(with PKCE) and implicit flows open the provider in a popup; client credentials and password flows
call the token endpoint directly. Register the docs page's own URL (shown in the dialog) as the
redirect URL with your provider, and make sure the token endpoint allows cross-origin requests from
the docs page.

The device flow is offered when the scheme has a `deviceAuthorization` flow (or the provider's
discovery document lists one): the dialog shows the code to enter on another device and waits for
approval. When a sign-in returns a refresh token, Kagger renews the access token in the background
once it expires.

`openIdConnect` schemes work the same way: Kagger reads the provider's discovery document when you
choose to sign in and offers the flows it supports. Pasting a token always works too.

#### Keycloak

Keycloak works through OpenID Connect; nothing in Kagger is specific to it. Point a scheme at the
realm's discovery document:

```yaml
components:
  securitySchemes:
    keycloak:
      type: openIdConnect
      openIdConnectUrl: https://keycloak.example.com/realms/my-realm/.well-known/openid-configuration
```

In the realm, create a client for the docs page: client authentication **off** (a public client),
standard flow **on**, the docs page's address under *Valid redirect URIs*, its origin under *Web
origins* (the page calls the token endpoint itself), and `S256` as the PKCE method. Then pass
`oauth: { clientId: 'your-client' }` so visitors only have to press Authorize.

Of the scopes a provider advertises, `openid`, `profile` and `email` are ticked to begin with; set
`oauth.scopes` to choose others. This is tested against Keycloak 26.

### Confirmation prompts

Kagger asks, in its own dialog, before:

- sending a `DELETE` request (with "Don't ask again in this tab");
- clearing the request history;
- removing all credentials;
- removing a saved environment, which also removes its credentials;
- resetting a console that holds something you typed.

Destructive prompts name exactly what is affected, and Cancel has the default focus.

Which requests ask is yours to decide:

```js
Kagger.mount('#docs', {
  url: '/openapi.json',
  confirmRequests: {
    methods: ['DELETE', 'PUT'],         // always ask for these (default: ['DELETE'])
    servers: ['production', 'api.acme.com'], // on these, ask for anything that changes data
  },
});
```

`servers` entries are matched against the environment's name and URL. `confirmRequests: false`
turns the request prompts off.

### What is kept in the browser

Nothing is sent anywhere except the requests you send yourself. Kagger keeps the following in the
visitor's browser, per spec:

| What                                              | Where            | Lifetime                         |
| ------------------------------------------------- | ---------------- | -------------------------------- |
| Console inputs, saved requests, history, environments | `localStorage`   | Until cleared. Off with `persist: false`. |
| Theme and code-sample language                    | `localStorage`   | Until cleared.                   |
| OAuth client ID (never the secret)                | `localStorage`   | Until cleared.                   |
| Credentials and variables, per environment        | `sessionStorage` | Until the tab closes.            |
| The docs sign-in (`login`): tokens, name and roles | `sessionStorage` | Until the tab closes, or "Sign out". |
| "Don't ask again" answers                         | `sessionStorage` | Until the tab closes.            |

Files chosen for upload are never stored, and a history entry keeps at most the first 20 kB of a
text response (nothing for images and other binary responses). An API key that the spec places in
a cookie is set as a cookie for the page's own site when a request is sent.

### Keyboard

| Keys                                   | What they do                                              |
| -------------------------------------- | --------------------------------------------------------- |
| <kbd>⌘K</kbd> / <kbd>Ctrl K</kbd>, <kbd>/</kbd> | Open search. Arrows move, <kbd>Enter</kbd> goes to the result. |
| <kbd>Tab</kbd> (first press)            | "Skip to content" link.                                   |
| <kbd>←</kbd> <kbd>→</kbd> <kbd>Home</kbd> <kbd>End</kbd> | Move between tabs (languages, schema variants).   |
| <kbd>↑</kbd> <kbd>↓</kbd>, typing       | Move in a select; typing jumps to a matching option.      |
| Arrows, <kbd>PageUp</kbd> <kbd>PageDown</kbd> | Move by day, week and month in the calendar.        |
| <kbd>Esc</kbd>                          | Close the topmost menu, prompt or dialog.                 |

### Events

`onEvent(name, detail)` is called as visitors use the page, and the same events are dispatched on
`window` as `kagger:event` (with `event.detail.name`), which suits script-tag embeds. Send them to
whatever analytics you use.

| Event          | Detail                                                  |
| -------------- | ------------------------------------------------------- |
| `spec-loaded`  | `title`, `version`, `operations` (a count)              |
| `navigate`     | `section`                                               |
| `search`       | `query`, `section` (the result that was chosen)         |
| `console-open` | `operationId`, `method`, `path`                         |
| `request`      | `operationId`, `method`, `path`, `status`, `ms`, `mock` |
| `auth-saved`   | `schemes` (their names only)                            |
| `feedback`     | `operationId`, `method`, `path`, `helpful`              |
| `sign-in`, `sign-out` | (nothing)                                        |
| `section`      | `section`, as one scrolls into view (embedded only; on its own page Kagger writes the hash instead) |
| `theme`        | `theme` (`'light'` or `'dark'`), when the visitor switches |
| `locale`       | `locale`, when the visitor picks a language            |

Details never contain credentials, request bodies, response bodies or feedback comments.

### Hiding endpoints

- `x-internal: true` on an operation hides it unless `showInternal` is set.
- `x-kagger-roles: [support, admin]` shows an operation only to pages whose `roles` option shares a
  role with it. An operation without the field is shown to everyone.
- Either may be written on a whole path instead, to cover every operation under it; an
  operation's own `x-kagger-roles` take precedence over its path's.
- `x-kagger-try-it: false` keeps an operation documented but removes its console.

Those options only decide what the page shows: anyone who can download the spec can still read
all of it. To really withhold endpoints, remove them from the document before it is served. Kagger
does that for you, taking out the hidden operations together with the schemas, parameters,
responses and tags only they used:

```js
// Node: decided per request, for example from the signed-in user
app.use('/docs', kagger({ spec: document, audience: (req) => ({ roles: req.user?.roles ?? [] }) }));

// or apply it yourself wherever the document is served
const { filterSpec } = require('api-kagger/express');
res.json(filterSpec(document, { roles: ['support'], showInternal: false }));
```

```python
# Python: the same filter, for use where your app serves the document
from kagger.filter import filter_spec
setup_kagger(app, spec=lambda request: filter_spec(document, roles=request.state.kagger["roles"]), guard=…)
```

```go
// Go: per request, or call kagger.FilterSpec yourself
kagger.Handler(kagger.Options{Spec: document, Assets: assets, Audience: func(r *http.Request) kagger.Audience {
	return kagger.Audience{Roles: rolesOf(r)}
}})
```

The three implementations are tested against one shared set of cases, so they agree.

```sh
kagger filter openapi.yaml --roles partner > partner.json   # for any other backend
kagger build openapi.yaml --roles partner -o partner-docs   # a static site for one audience
```

With an `audience`, the document is served with `Cache-Control: private, no-store`, so a shared
cache cannot hand one visitor another's version.

### React and Vue

Inside a React or Vue application, use the component instead of calling `mount()` yourself. Both
are thin wrappers (Kagger brings its own renderer), and both default to `embedded: true`, so give
the element a height.

```jsx
import { Kagger } from 'api-kagger/react';
import 'api-kagger/kagger.css';

<Kagger className="docs" url="/openapi.json" title="Acme API" theme={theme}
        onEvent={(name, detail) => name === 'navigate' && router.replace(`/docs/${detail.section}`)} />
```

```vue
<script setup>
import { Kagger } from 'api-kagger/vue';
import 'api-kagger/kagger.css';
</script>

<template>
  <Kagger class="docs" :options="{ url: '/openapi.json', title: 'Acme API', theme }" @event="onKaggerEvent" />
</template>
```

In React the options are props; in Vue they are one `options` object, and events also arrive as
`@event(name, detail)`. Changing a prop updates Kagger in place. `examples/react.html` and
`examples/vue.html` are small applications that use them (open them through `npm run dev`).

### Plugins

Three places where you can add to Kagger without forking it. A plugin is a plain object, and each
hook is handed a DOM element to fill, so it works with any framework or none.

```js
Kagger.mount('#docs', {
  url: '/openapi.json',
  plugins: [
    {
      name: 'rate-limits',
      // Under each endpoint's description. `extensions` holds the operation's x-… fields.
      operation: (op, el) => {
        if (op.extensions['x-rate-limit']) el.textContent = `Rate limit: ${op.extensions['x-rate-limit']}`;
      },
    },
    {
      name: 'csv-table',
      // Your own view of a response; the first plugin whose `match` accepts it replaces the default.
      response: {
        match: (res) => res.contentType.startsWith('text/csv'),
        render: (res, el) => {
          el.append(tableFrom(res.body));
          return () => { /* optional: undo, when the element goes away */ };
        },
      },
      // A last change to each request, after `onRequest`.
      request: (req) => ({ ...req, headers: { ...req.headers, 'X-Trace': crypto.randomUUID() } }),
    },
  ],
});
```

| Hook | Receives | For |
| --- | --- | --- |
| `operation(op, el)` | `operationId`, `method`, `path`, `tags`, `summary`, `deprecated`, `extensions` | badges, notes, links built from vendor extensions |
| `response.match(res)` / `response.render(res, el)` | `status`, `contentType`, `body` (text), `blobUrl` (binary), `headers`, `operation` | tables for CSV, maps for GeoJSON, players for media |
| `request(req)` | `method`, `url`, `headers`, `body` | signatures and headers of your own |

Each filled element carries the class `plugin-<name>`. A plugin that throws is reported in the
console and the page carries on. Plugins contain functions, so they cannot be passed through the
`data-kagger` attribute or an adapter's options: mount from a script file of your own.

This is deliberately small. There is no way to replace Kagger's own components or layout.

### Inside another application

By default Kagger owns the page: it scrolls the window, writes the section into the URL hash and
sets the page title. With `embedded: true` it lives inside a page of your application instead:

```html
<div id="docs" style="height: 100%"></div>   <!-- any box with a height -->
```

```js
const docs = Kagger.mount('#docs', {
  url: '/openapi.json',
  embedded: true,
  section: currentSectionFromYourRouter,      // optional: where to start
  onEvent: (name, detail) => {
    // "navigate": the visitor chose a section. "section": one scrolled into view.
    if (name === 'navigate' || name === 'section') yourRouter.replace(`/docs/${detail.section}`);
  },
});
// later, from your router: docs.update({ ...options, section: 'op-listpets' })
```

Embedded, Kagger:

- scrolls inside its own box and leaves the page's scroll position alone;
- never touches the address bar or the page title, so a hash router keeps working;
- lays itself out for the width of its box, not the window (a narrow panel gets the phone layout);
- keeps its dialogs, menus and sidebar inside the box;
- only answers its keyboard shortcuts while the focus is inside it;
- does not reset the page's margins or add anything to `<html>`.

Two things to get right on your side. The box needs a height that does not depend on its content
(in a grid, use `minmax(0, 1fr)` rather than `1fr` for its track and `overflow: hidden` on the
cell, or it grows to fit the docs, in Safari especially). And
Kagger is not sealed off in a shadow root: a rule in your stylesheet that names bare elements, such
as `main { … }` or `nav a { … }`, also matches the `<main>` and `<nav>` inside Kagger. Scope such
rules with a class.

The buttons that copy a link to a section are hidden, since the address is yours to shape.
[`examples/embedded.html`](examples/embedded.html) is a small dashboard with a hash router that
does all of this.

### Docs behind your own sign-in

When your application already has a login, serve the spec only to signed-in users and let Kagger
ask for it the way the rest of your pages do. Nothing here involves an identity provider.

```js
Kagger.mount('#docs', {
  url: '/admin/api/openapi.json',
  // A cookie session: send the cookie with the request.
  request: { credentials: 'include' },
  // A token your app holds: send it as a header instead.
  // request: { headers: { Authorization: `Bearer ${token}` } },
  onError: ({ status }) => {
    // The session ended: send the visitor to your sign-in and bring them back.
    if (status === 401) location.assign(`/login?next=${encodeURIComponent(location.pathname)}`);
    if (status === 403) return 'Your account does not have access to the API reference.';
  },
});
```

If the spec arrives inside another response, or needs a request of your own, fetch it yourself:

```js
Kagger.mount('#docs', {
  url: '/admin/api/meta',
  loadSpec: async (url) => {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw Object.assign(new Error('Could not load the API reference.'), { status: res.status });
    return (await res.json()).openapi;      // an object, or JSON or YAML text
  },
});
```

Protect the page that mounts Kagger the same way you protect any other page of your application;
the adapters' routes can sit behind your framework's auth middleware. Pair this with
[`audience`](#hiding-endpoints) to give different users different endpoints.

### Signing in to the docs

With `login`, visitors sign in through your OpenID Connect provider (Keycloak, Auth0, Entra ID,
Okta…) before or while reading:

```js
Kagger.mount('#docs', {
  url: '/docs/openapi.json',
  login: {
    issuer: 'https://keycloak.example.com/realms/acme',
    clientId: 'api-docs',      // a public client; authorization code with PKCE
    required: true,            // show only a sign-in prompt until they have signed in
    scheme: 'keycloak',        // also use their token for this security scheme in the console
  },
});
```

Signing in does three things:

1. **Roles.** The visitor's roles are read from the token (Keycloak's `realm_access.roles` and
   `resource_access.<clientId>.roles`, or `roles` and `groups`; `rolesClaim` names another place)
   and added to `roles`, so endpoints marked `x-kagger-roles` appear for the people meant to see them.
2. **The spec request carries the token**, as `Authorization: Bearer …`, when the spec comes from
   the page's own origin or one listed in `sendTokenTo`. It is never sent anywhere else.
3. **The console is ready**, when `scheme` names one of the spec's security schemes.

The session lasts for the browser tab and is renewed with the provider's refresh token.

A page cannot keep anything from the person using it, so on its own this is a convenience, not
protection. To protect a spec, the server must check the token before it answers. The adapters do
that for you:

```js
// Node: `verify` checks the token; the roles in it decide what the document contains.
app.use('/docs', kagger({
  spec: document,
  login: { issuer: 'https://keycloak.example.com/realms/acme', clientId: 'api-docs', required: true },
  verify: true,                            // tokens must be for this client; or { audience: 'my-api' }
}));
```

```python
# Python (FastAPI, Starlette, Flask, Django): the same check as a guard
from kagger.auth import token_guard
setup_kagger(app, spec=load_spec, login={"issuer": ISSUER, "clientId": "api-docs", "required": True},
             guard=token_guard(ISSUER, audience="api-docs"))
```

A token is accepted when its signature matches the keys the provider publishes, it comes from that
issuer, it has not expired, and it was issued for the expected audience. In Node that audience is
`login.clientId` unless you name another, so a token the same provider issued for a different
application is refused (`audience: null` accepts any). In Python, pass `audience=` yourself:
without it, any token from the issuer is accepted. Unsigned and
HMAC-signed tokens are always refused. Without a valid token the document answers `401`; the page
itself stays reachable, since that is where the visitor signs in. The verified token is passed on
(`req.kagger` in Node; `request.state.kagger`, `flask.g.kagger` or `request.kagger` in Python) as
`{ claims, roles }`, so `spec` and `audience` can use it. Neither adapter needs a dependency for
this; the Python one verifies RSA signatures (RS256/384/512), which is what Keycloak, Auth0, Entra
ID and Okta issue by default. `createTokenVerifier()` is exported for use in your own routes.

A build of the standalone app takes the same settings from its environment
(`VITE_KAGGER_LOGIN_ISSUER`, `VITE_KAGGER_LOGIN_CLIENT`, and optionally `_REQUIRED=1` and
`_SCHEME=<scheme>`), never from its address: a link must not be able to choose where visitors
sign in. On the dev server only, `?login=<issuer>&client=<clientId>` works for trying it out.

### WebSocket channels

For an AsyncAPI document whose selected server is `ws://` or `wss://`, each channel gets a live
console: fill in the channel's parameters, connect, and messages are listed as they arrive. Channels
you may publish to also get a message box, starting from the example in the spec.

A browser cannot set headers on a WebSocket, so the address is editable: add a token or anything
else the server expects to the query string. Other protocols (MQTT, Kafka, AMQP) are documented
but cannot be tried from a page.

### Request signing

- **AWS Signature V4:** a security scheme marked `x-amazon-apigateway-authtype: awsSigv4` (as API
  Gateway exports it) is signed automatically. Enter `accessKeyId:secretAccessKey` in the Authorize
  dialog, with `:sessionToken` for temporary credentials. Region and service are read from the
  server's host name, or from `x-kagger-sigv4: { region, service }` on the scheme. JSON and text
  bodies are supported; form and file bodies are not yet.
- **Anything else** (HMAC signatures, request ids, custom headers): use the `onRequest` option,
  which receives the request and returns the one to send.

```js
Kagger.mount('#docs', {
  url: '/openapi.json',
  onRequest: async (request) => ({
    ...request,
    headers: { ...request.headers, 'X-Signature': await sign(request.method, request.url, request.body) },
  }),
});
```

## Command line

```sh
kagger build openapi.yaml -o docs        # a folder you can host anywhere (GitHub Pages, S3, …)
kagger build openapi.yaml --single-file  # everything in one index.html
kagger serve openapi.yaml                # local preview; edits to the file show on refresh
kagger lint openapi.yaml                 # report gaps that make the docs worse
kagger mock openapi.yaml                 # serve example responses, before the API exists
kagger diff v1.yaml v2.yaml              # list what changed, breaking changes first
kagger run openapi.yaml requests.json    # run saved requests and check the responses
kagger verify openapi.yaml --server URL  # call a running server and report where it departs from the spec
kagger filter openapi.yaml --roles partner  # print the spec without what an audience may not see
kagger copy-assets public/kagger         # copy kagger.js, kagger.css and kagger-khmer.css into a folder you serve
```

The spec is inlined into the page, together with any files it references, so the output also works
when opened straight from disk. `--title`, `--page-title`, `--logo`, `--cobrand`, `--accent`, `--theme`,
`--server` and `--no-try-it` customise it, and `--roles` / `--show-internal` build it for one
[audience](#hiding-endpoints). `serve` and `mock` take `--port`; `kagger --help` lists everything and
`kagger --version` prints the version. From a checkout, run it as `node bin/kagger.mjs`.

`kagger copy-assets [dir]` (default `./kagger`) is for applications that serve the browser files
themselves rather than through an adapter. It copies the licence too, checks every file against
`SHA256SUMS`, and exits with status 1, having written nothing, if one is missing or does not match.
With `--linked` it copies `kagger.linked.css` and the `fonts/` folder in place of `kagger.css` and
`kagger-khmer.css`, for a [policy without `font-src data:`](#content-security-policy).

### Running a collection

Saved requests can be run in order, in the page ("Run all" in the Requests dialog) or in CI:

```sh
kagger run openapi.yaml requests.json --server https://staging.acme.dev --auth bearerAuth=$TOKEN
```

`requests.json` is the file the Requests dialog exports. Each request passes when its checks hold.
A request saved while a response is on screen keeps that response's status as a check, along with
"matches the spec"; other requests are only checked against the spec. Values captured as variables
are passed on to the requests that follow, so a "create" can feed the "read" after it. The command
exits with status 1 when any request fails; `--var name=value` sets starting variables and `--bail`
stops at the first failure.

### Checking a server against its spec

`kagger verify` calls each endpoint of a running server with the examples the spec gives, and
compares the answers with what the spec documents: the status, the content type and the shape of
the body. It finds drift without anyone writing tests.

```sh
kagger verify openapi.yaml --server https://staging.acme.dev --auth bearerAuth=$TOKEN
```

```text
ok       GET /campsites  → 200 in 41 ms
DRIFT    GET /campsites/{campsiteId}  → 200 in 18 ms
         1 difference from the documented 200 response.
         price_per_night: expected number, got string
skipped  POST /reservations
         It changes data. Pass --unsafe to call it.
```

- Only `GET`, `HEAD` and `OPTIONS` are called unless you pass `--unsafe`. Point that at a test
  environment: it really sends the `POST`s and `DELETE`s.
- An endpoint is skipped when a required parameter has no example. Add one to the spec, or pass
  `--param campsiteId=cs_1`. File uploads and event streams are always skipped.
- A documented error counts as a match (the server did what the spec says). `--strict` treats a 4xx
  or 5xx answer as drift, on the grounds that the spec's examples should describe a request that works.
- `--operation getCampsite` or `--operation "GET /campsites"` checks only those; `--bail` stops at
  the first problem; `--timeout 5000` gives up on a slow request sooner (the default is 15 seconds);
  `--format json` prints the full report.

The exit status is 1 when something drifted or could not be reached, so it can gate a deploy.

#### Signing in from the command line

`kagger verify` and `kagger run` take a ready-made credential with `--auth scheme=value`, or sign
in themselves for an OAuth 2 or OpenID Connect scheme:

```sh
# as the client itself (client credentials); the secret can also come from KAGGER_CLIENT_SECRET
kagger verify openapi.yaml --oauth keycloak --client-id ci-robot --client-secret "$SECRET"

# as a person, without a browser on this machine: prints a code to approve elsewhere (device flow)
kagger run openapi.yaml requests.json --oauth keycloak --client-id cli
```

`--scope` (repeatable) asks for scopes. HTTP Digest (`--auth digestAuth=user:password`) and cookie
keys work here too.

### Linting

`kagger lint` checks documentation quality rather than schema validity: missing summaries and
descriptions, undocumented responses, path parameters that do not match their path, duplicate
operation ids, undefined security schemes, unused schemas and so on. Each finding is an error, a
warning or a suggestion.

```sh
kagger lint openapi.yaml                    # exit status 1 if there are errors
kagger lint openapi.yaml --fail-on warning  # stricter, for CI
kagger lint openapi.yaml --format json      # machine-readable
kagger lint openapi.yaml --format github    # annotations on the file, in GitHub Actions
```

Each finding says which line of the file it is about (`line` in the JSON output).

The same report is available in the page with the `lint` option; the standalone app turns it on.

#### Rules of your own

Put a `.kagger-lint.yaml` (or `.yml`, `.json`) next to where you run the command, or pass
`--config <file>`. The page takes the same object as its `lint` option.

```yaml
extends: strict            # recommended (default), strict or minimal
rules:
  error-response: off      # turn a rule off…
  operation-id: error      # …or change its severity
custom:
  - id: operation-id-case
    target: operation
    field: operationId
    casing: camel
    severity: error
  - id: path-kebab
    target: path
    pattern: '^(/([a-z0-9-]+|\{[^}]+\}))+$'
    message: '{value} should be lower-case with dashes.'
  - id: owner
    target: operation
    field: x-owner         # required, since no other check is given
    when: { method: [post, put, delete] }
```

- **Presets.** `strict` raises suggestions to warnings and warnings to errors; `minimal` keeps only
  errors. `--preset <name>` sets it from the command line. Presets move the built-in rules only.
- **Targets.** `info`, `tag`, `path`, `operation`, `parameter`, `response`, `schema` and `property`.
  `field` is a dot path inside each one (`schema.format`, `contact.email`) and defaults to its name.
- **Checks.** `required`, `pattern`, `notPattern`, `casing` (`camel`, `snake`, `kebab`, `pascal`),
  `enum`, `minLength` and `maxLength`. A missing value only fails when `required` is set or no other
  check is given.
- **Filters.** `when` narrows a rule by `method`, `tag`, `path` (a regular expression) or, for
  parameters, `in`.

To silence rules in the spec itself, add `x-kagger-lint-ignore` to an operation, a path, a schema or
the document root: a list of rule ids, or `true` for all of them.

```yaml
paths:
  /legacy/export:
    get:
      x-kagger-lint-ignore: [operation-id-case, error-response]
```

The JSON output (`--format json`) names the rule behind every finding; those ids are what `rules`
and `x-kagger-lint-ignore` take.

### Comparing versions

`kagger diff old.yaml new.yaml` lists what changed between two versions of a spec, sorted into
breaking, deprecated, changed and added. It judges requests and responses in opposite directions: a
newly required request field breaks callers, and so does a removed response field.

```sh
kagger diff v1.yaml v2.yaml --fail-on-breaking   # exit status 1 for CI
kagger diff v1.yaml v2.yaml --format markdown    # a changelog entry to paste
```

Pass the older spec as the `previous` option and the page shows the same comparison in its
introduction, with each change linking to its endpoint. Give a list of older specs, newest first
(or repeat `--previous` on the command line), and it becomes a changelog with one entry per release.

### Mock server

`kagger mock openapi.yaml` answers every endpoint in the spec with its documented example, or one
generated from the schema, using the first success status the endpoint documents.

- Endpoints that require credentials answer 401 until a credential is sent (any value is accepted).
- Missing required query or header parameters answer 400.
- `Prefer: code=404` returns that documented status; `Prefer: example=<name>` picks a named example.
- Cross-origin requests are allowed, so a front end on another port can call it.
- The spec is re-read when the file changes.

The same mock can run inside the page with no server at all: the `mock` option adds a "Mock (in
this browser)" environment, which is how a statically hosted demo keeps a working console.

`kagger serve openapi.yaml --mock` serves the docs and the mock together and points the console at
the mock, so "Try it" works for an API that is not built yet.

## GitHub Action

The repository is also an action, so a pull request can be checked in a few lines:

```yaml
- uses: actions/checkout@v4
- uses: kvsovanreach/api-kagger@main
  with:
    command: lint            # findings appear as annotations on the spec's lines
    spec: openapi.yaml
    fail-on: warning
- uses: kvsovanreach/api-kagger@main
  with:
    command: diff            # the change list goes to the job summary
    spec: openapi.yaml
    previous: https://api.acme.dev/openapi.yaml
    args: --fail-on-breaking
- uses: kvsovanreach/api-kagger@main
  with:
    command: verify          # does staging still match the spec?
    spec: openapi.yaml
    server: https://staging.acme.dev
    args: --oauth keycloak --client-id ci --client-secret ${{ secrets.CI_SECRET }}
```

`command` is `lint`, `diff`, `verify`, `build` or `filter`; `args` takes any other command-line
option. The action builds the command line from its own checkout on first use, which adds about
half a minute to a job. Pin a tag or commit instead of `main` once there is a release.

## Framework adapters

Each adapter serves the page together with its script and stylesheet, so there is nothing to copy.

Every adapter sends the bundle compressed (about 140 kB instead of 470 kB for the script; Brotli
or gzip from Node, gzip from the others), answers repeat visits with `304 Not Modified`, and sets
`X-Content-Type-Options: nosniff`. The exception is Spring Boot, where the bundle is a static
resource: set `server.compression.enabled=true` to compress it.

### Express, Connect and plain Node

```js
import express from 'express';
import { kagger } from 'api-kagger/express';

const app = express();

// Point it at a spec your app already serves…
app.use('/docs', kagger({ url: '/openapi.json' }));

// …or hand it the document and it serves that too (at /docs/openapi.json).
app.use('/docs', kagger({ spec: openapiDocument, title: 'Acme API' }));
```

It accepts every option above, plus:

| Option      | What it does                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------- |
| `spec`      | The document, or a function returning it or a promise for it (called per request).                            |
| `pageTitle` | The page's `<title>`.                                                                                         |
| `assetsUrl` | Load `kagger.js`, `kagger.css` and `kagger-khmer.css` from this URL instead of the bundled copies.            |
| `fonts`     | `'linked'` serves the typeface as font files instead of `data:` URLs, for a strict [Content-Security-Policy](#content-security-policy). |
| `favicon`   | The page's icon: a URL, or `false` for none. Defaults to the Kagger mark, so browsers do not ask for `/favicon.ico`. |
| `verify`    | Check the visitor's access token before serving the document: `true`, or `{ issuer, audience, … }`. See [Signing in to the docs](#signing-in-to-the-docs). |
| `allowFraming` | Origins that may show the docs in a frame (only the same origin may by default), or `true` for no restriction. |
| `audience`  | `{ roles, showInternal }`, or a function of the request returning it: [removes what that visitor may not see](#hiding-endpoints) from the served document. Needs `spec`. |
| `basePath`  | Where the docs live when used as a plain `http` handler: `createServer(kagger({ spec, basePath: '/docs' }))`. |

CommonJS works as well: `const { kagger } = require('api-kagger/express')`.

### Fastify

```js
import kagger from 'api-kagger/fastify';

await app.register(kagger, { routePrefix: '/docs', url: '/openapi.json' });
// With @fastify/swagger, hand it the generated document:
await app.register(kagger, { routePrefix: '/docs', spec: () => app.swagger() });
```

### NestJS

Call it where you would call `SwaggerModule.setup()`. It works on both the Express and the Fastify
platform:

```ts
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { KaggerModule } from 'api-kagger/nestjs';

const document = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Acme API').build());
KaggerModule.setup('docs', app, document, { title: 'Acme API' });
```

### FastAPI and Starlette

Install it with `pip install api-kagger`. `spec=` serves a document of your own (a dict, or a
function of the request) and `guard=` decides who may see the page and the document; Flask and
Django take the same two. See [the Python adapter's README](adapters/python/README.md).

```python
from fastapi import FastAPI
from kagger import setup_kagger

app = FastAPI(title="Acme API")
setup_kagger(app)  # replaces the built-in Swagger UI at /docs
```

Options are keyword arguments in snake case (`accent_color="#e11d48"`, `try_it=False`, …). See
[adapters/python](adapters/python/README.md) for installation and the full list.

### Flask and Django

The same Python package covers both:

```python
from kagger.flask import init_kagger
init_kagger(app, openapi_url="/openapi.json")            # Flask: docs at /docs

from kagger.django import kagger_urls
urlpatterns += kagger_urls("docs/", openapi_url="/api/schema/")   # Django and DRF
```

### Go

A plain `http.Handler` for `net/http`, chi, gin and echo. See [adapters/go](adapters/go/README.md).

```go
mux.Handle("/docs/", http.StripPrefix("/docs", kagger.Handler(kagger.Options{
	SpecURL: "/openapi.json",
	Assets:  assets, // an embed.FS holding kagger.js, kagger.css and (optionally) kagger-khmer.css
})))
```

### Laravel and ASP.NET Core

A Laravel service provider ([adapters/laravel](adapters/laravel/README.md)) and an ASP.NET Core
endpoint mapping, `app.MapKagger("/docs")` ([adapters/aspnet](adapters/aspnet/README.md)).

### Rails, Sinatra and other Rack applications

```ruby
mount Kagger::App.new(url: "/openapi.json", title: "Acme API") => "/docs"   # config/routes.rb
```

A Rack application with no dependencies; `spec:` and `guard:` serve a document per visitor and
decide who may see it. See [adapters/ruby](adapters/ruby/README.md).

### Spring Boot

Add the starter and open `/docs`. It reads the document from `/v3/api-docs`, where springdoc-openapi
publishes it, and is configured through `kagger.*` properties. See
[adapters/spring](adapters/spring/README.md).

## VS Code

`editors/vscode` is an extension that previews the OpenAPI, Swagger 2.0 or AsyncAPI file you are
editing, beside the editor, and reports the lint findings in the Problems panel on the lines they
are about. It reads the same `.kagger-lint.yaml` as the command line.

```sh
npm run build && npm run build:vscode
cd editors/vscode && npx @vscode/vsce package   # writes kagger-vscode-<version>.vsix
code --install-extension kagger-vscode-0.2.4.vsix
```

Then open a spec and run **Kagger: Open Preview to the Side** (<kbd>⌘K</kbd> <kbd>P</kbd>). The
extension is not on the Marketplace yet. See [its README](editors/vscode/README.md) for the settings.

## Security

Kagger renders documents you may not have written, so it treats the spec, and whatever an identity
provider answers, as untrusted:

- **No HTML from the spec.** Descriptions are Markdown rendered to elements, never injected as
  HTML. Links in them must be `http(s)`.
- **No script URLs.** Authorization, token and device-verification addresses, the `logo`, `links`
  and `editUrl` options are only used when they are web addresses (`mailto:` is allowed for links,
  image data for logos). A `javascript:` address is dropped.
- **Credentials stay in the tab.** What you enter under Authorize is kept in `sessionStorage`, per
  spec and per server, and is only sent to the server it was entered for. Usage events and
  feedback never contain it. (Console inputs and response history are a separate matter; see
  [What is kept in the browser](#what-is-kept-in-the-browser).)
- **OAuth.** The authorization-code flow uses PKCE and a random `state`; the result is only accepted
  from a window on the page's own origin.
- **Files a spec references.** A spec loaded from the network may reference other web addresses but
  not local files, so `kagger build https://…` cannot be made to copy files from your machine into
  the output. Only `http(s)` and `file` references are followed, and remote reads are limited to
  30 seconds and 50 MB.
- **Private keys.** A key given for a [key-pair scheme](#key-pair-credentials) is imported so
  that the page cannot read it back, is kept in memory only and is never stored or sent; it is
  used to sign. A script running in the page could still ask it to sign while the tab is open.
- **Patterns from a spec.** A schema `pattern` that could take exponential time on the wrong
  input is recognised and not run, so a spec cannot freeze the reader's tab with it.
- **The docs sign-in.** A visitor's token is only sent with the spec request to the page's own
  origin, or to origins you list in `login.sendTokenTo`. The roles the page reads from it are a
  convenience; what withholds anything is the server checking the token
  ([`verify`](#signing-in-to-the-docs)) and filtering the spec ([`audience`](#hiding-endpoints)).
- **WebSocket consoles** connect only when the visitor presses Connect, to the address shown.
- **Framing.** The Node, Python, Ruby and Go adapters send `frame-ancestors 'self'` with the
  page, so another site cannot put the docs in a frame and steer a visitor's clicks onto the
  console. `allowFraming` (`allow_framing`, `AllowFraming`) names other origins that may. An
  application that sets its own Content-Security-Policy keeps it; the Spring, Laravel and ASP.NET
  adapters leave framing to your application.
- **Servers.** `kagger serve` and `kagger mock` listen on `127.0.0.1` only, and answer only when
  addressed as localhost (`--allow-host` adds a name), so a page elsewhere cannot reach them by
  pointing a domain of its own at your machine. The adapters answer
  `GET` and `HEAD`, send `X-Content-Type-Options: nosniff`, escape every option written into
  the page, and emit no inline script, so they work under a strict
  [Content-Security-Policy](#content-security-policy).

Two things remain yours to decide. The console sends requests from the visitor's browser to the
servers the spec lists, so only publish specs whose servers you mean people to call. And
`allowOpenSpec` (on in the standalone app, as is `?spec=`) lets a visitor load any spec under your
origin's name; leave it off where that would be misleading.

To report a vulnerability, see [SECURITY.md](SECURITY.md).

### Content-Security-Policy

Kagger runs under a policy that allows nothing inline. The adapters' page has no inline script (the
options ride on the element as `data-kagger='{…}'`, which `kagger.js` reads when it loads) and no
inline styles. What the policy must allow:

| Directive | Needs | Why |
| --- | --- | --- |
| `script-src` | wherever `kagger.js` is served from | |
| `style-src` | wherever the stylesheets are served from | No `'unsafe-inline'`. `kagger-khmer.css` is a second stylesheet from the same folder as `kagger.css`. |
| `font-src` | `data:` with `kagger.css`, or just the stylesheet's origin with `kagger.linked.css` | See below. |
| `connect-src` | the spec, the API servers the console calls, and your identity provider's token endpoint | |
| `img-src` | the origin of your logo; `blob:` to preview image responses | |
| `frame-src` | nothing | Sign-in opens a window, not a frame. |
| `worker-src`, `'unsafe-eval'`, `'wasm-unsafe-eval'` | nothing | No workers, no `eval`, no WebAssembly. |

For a page served with its files and its API from one origin, this is a complete policy:

```
default-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self' https://api.example.com
```

**Signing and key pairs.** [Key-pair credentials](#key-pair-credentials), AWS signatures and
Digest use the browser's Web Crypto, which no directive governs: nothing to add. What it does need
is a secure context, so the page must be on `https://` or `localhost`; on plain `http://` under
another host name the browser withholds `crypto.subtle`, and adding a private key is refused with a
message saying so. Signed requests go to the API like any other (`connect-src`), and a key-bound token is
asked for at the scheme's token endpoint, which `connect-src` must also allow.

**Fonts.** `kagger.css` carries the typeface as `data:` URLs so that it is one file, which needs
`font-src data:`. For a policy without it, serve `kagger.linked.css` and the `fonts/` folder
instead (both are in `dist/lib`); the Node adapters do that with `fonts: 'linked'`. The Khmer files
are then fetched by the browser only when Khmer text is on the page, with no extra stylesheet.

**Your own page.** Mount without an inline script the same way the adapters do:

```html
<link rel="stylesheet" href="/kagger/kagger.linked.css" />
<div data-kagger='{"url": "/openapi.json", "title": "Acme API"}'></div>
<script src="/kagger/kagger.js"></script>
```

Options that are functions (`onRequest`, `loadSpec`, `onError`) cannot be written in an attribute;
for those, call `Kagger.mount()` from a script file of your own. `Kagger.autoMount()` picks up
elements added after the page loaded, and `Kagger.mounted` lists the instances it created.

A static site from `kagger build` inlines the spec in a script, so it needs `'unsafe-inline'` or a
hash; serve the docs through an adapter when the policy is strict.

## Supported specs

| Format        | Notes                                                                                  |
| ------------- | -------------------------------------------------------------------------------------- |
| GraphQL       | From an endpoint (`graphql: '/graphql'`, by introspection) or a saved introspection result. Queries and mutations can be sent from the console; subscriptions are documented only. Schema language (SDL) files are not read. |
| AsyncAPI 2 and 3 | Channels and their messages. Channels on a `ws://` or `wss://` server get a [live console](#websocket-channels); other protocols (MQTT, Kafka, AMQP) are documented only. |
| OpenAPI 3.1   | Including webhooks, type arrays, `const` and schema `examples`.                        |
| OpenAPI 3.0   | Including callbacks, named examples, `oneOf`/`anyOf`/`allOf` and `nullable`.           |
| Swagger 2.0   | Converted on load.                                                                     |
| External refs | `$ref`s to other files and URLs are fetched and bundled, including cycles across files. |

## Development

```sh
npm install
npm run dev            # standalone app with a sample spec and a mock API
npm run build          # dist/app (standalone), dist/lib (embeddable), dist/types, adapter assets
```

| Command                 | What it checks                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `npm test`              | Unit tests. Also runs the generated code samples in every language installed on the machine; `KAGGER_DOCKER=1 npm test` runs the PHP and C# ones in containers. |
| `npm run smoke`         | The app end to end in Chrome, against the dev server.                                      |
| `npm run smoke:embed`   | The embeddable bundle in Chrome.                                                           |
| `npm run test:mobile`   | Phone and tablet widths, against the dev server: nothing wider than the screen, tap targets, text size, and that no control is lost. |
| `npm run a11y`          | An axe-core audit in both themes and on a phone viewport, plus keyboard checks.            |
| `npm run test:adapters` | The Node adapters against real servers.                                                    |
| `npm run test:cli`      | The command line, including opening its output from disk.                                  |
| `npm run test:vscode`   | The VS Code extension, against a stand-in for the editor and a real browser for the preview (after `npm run build:vscode`). |

The browser tests need Chrome installed, and `smoke` and `a11y` expect `npm run dev` to be running.
Set `BROWSER=firefox` or `BROWSER=webkit` to run `smoke` and `smoke:embed` in those instead (after
`npx playwright-core install firefox webkit`). The CI workflow that runs all of this is switched
off for now: it starts only by hand, from the repository's Actions tab.

The other adapters have their own tests under `adapters/`: `pytest` in `adapters/python`,
`go test ./...` in `adapters/go`, `mvn test` in `adapters/spring`, and
`php tests/page_test.php` in `adapters/laravel`, `ruby test/kagger_test.rb` in `adapters/ruby` and `dotnet test` in
`adapters/aspnet/Kagger.AspNetCore.Tests`. `npm run test:all-adapters` runs all of them, using
Docker for the languages that are not installed.
`npm run version:set <version>` writes a version into every package at once, and
`node scripts/perf.mjs <pageUrl>` times a page becoming usable and a burst of scrolling.

### Project layout

```text
src/            the app: components, spec parsing, request building, code samples
shared/         code used by both the browser bundle and the command line
bin/            the kagger command line
editors/        the VS Code extension
adapters/       node (Express, Fastify, NestJS), python (FastAPI, Flask, Django), ruby (Rack), spring, go, laravel, aspnet
public/         the sample spec and favicon used by the standalone app
tests/          unit tests and fixtures
scripts/        browser tests, the accessibility audit and build helpers
action.yml      the GitHub Action (it runs scripts/action.sh)
assets/         logo files
docs/           README screenshots, the embedding guide and the guide for moving from Swagger UI
src/fonts/      the bundled Khmer Digital font, split into Latin and Khmer files, and its license
```

## Status

Kagger is young (a 0.x release). The browser tests run in Chrome, Firefox and WebKit (the engine
behind Safari), and the generated code samples are executed in all eight languages. Sign-in is
tested against Keycloak 26. Issues and pull requests are welcome.

Known limits:

- **npm and PyPI are published** (`npm install api-kagger`, `pip install api-kagger`). The Ruby,
  Java, .NET and PHP packages and the VS Code extension are not on their registries yet, so those
  are built from this repository; see [RELEASING.md](RELEASING.md).
- **Khmer** is a draft that a native speaker has not reviewed. The individual lint findings, the
  version comparison and field-level validation messages are English only.
- **Mutual TLS** is left to the browser, and message brokers other than WebSocket have no console.
- **The spec filter** exists for Node, Python and Go. For Ruby, PHP, Java and .NET, run
  `kagger filter` or filter where the document is produced. Token verification exists for Node
  and Python.
- **Embedded mode is not isolated** in a shadow root, so a host stylesheet's bare element
  selectors reach Kagger's elements.
- **The VS Code extension and the GitHub Action** have only been exercised outside their hosts (a
  stand-in editor; the action's script run locally).

## Credits

The interface is set in **Khmer Digital**, the typeface of Cambodia's Ministry of Post and
Telecommunications (MPTC), published by Suon Pisey at
[pisey-suon/mptc-khmerDigitalFont](https://github.com/pisey-suon/mptc-khmerDigitalFont) under the
[SIL Open Font License 1.1](src/fonts/OFL.txt).

## License

[MIT](LICENSE)
