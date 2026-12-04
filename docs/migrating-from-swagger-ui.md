# Moving from Swagger UI to Kagger

Kagger reads the same OpenAPI document Swagger UI does, so moving is mostly a matter of swapping
the page and translating a handful of options. Nothing in your spec has to change.

## The page

Swagger UI:

```html
<link rel="stylesheet" href="swagger-ui.css" />
<div id="swagger-ui"></div>
<script src="swagger-ui-bundle.js"></script>
<script>
  SwaggerUIBundle({ url: '/openapi.json', dom_id: '#swagger-ui' });
</script>
```

Kagger:

```html
<link rel="stylesheet" href="kagger.css" />
<div id="docs"></div>
<script src="kagger.js"></script>
<script>
  Kagger.mount('#docs', { url: '/openapi.json' });
</script>
```

`Kagger.mount()` returns `{ update, unmount }`, where Swagger UI returns the system object.

## In a framework

| You have | Replace it with |
| --- | --- |
| `swagger-ui-express`: `app.use('/docs', swaggerUi.serve, swaggerUi.setup(document))` | `app.use('/docs', kagger({ spec: document }))` from `api-kagger/express` |
| `@fastify/swagger-ui` | `app.register(require('api-kagger/fastify'), { routePrefix: '/docs', url: '/openapi.json' })` |
| NestJS `SwaggerModule.setup('docs', app, document)` | `KaggerModule.setup('/docs', app, document)` from `api-kagger/nestjs`; keep `SwaggerModule.createDocument()` |
| FastAPI's built-in `/docs` | `setup_kagger(app)`, which takes over `/docs` |
| `flask-swagger-ui`, `drf-spectacular`'s Swagger view | the Flask and Django helpers in `adapters/python` |
| springdoc's `swagger-ui.html` | the Spring Boot starter; it reads springdoc's `/v3/api-docs` by default |
| Swashbuckle's `app.UseSwaggerUI()` | `app.MapKagger("/docs")`; keep `app.UseSwagger()` for the document |
| `http-swagger` (Go) | `kagger.Handler(kagger.Options{…})` |
| `rswag-ui` (Rails) | `mount Kagger::App.new(url: "/api-docs/v1/swagger.yaml") => "/docs"`; keep `rswag-specs` for the document |
| L5-Swagger (Laravel) | the Laravel service provider; point `kagger.spec_url` at the document |

The generator that produces your document stays as it is. Only the viewer changes.

## Options

| Swagger UI | Kagger | Notes |
| --- | --- | --- |
| `url` | `url` | |
| `spec` | `spec` | An object, or JSON or YAML text. |
| `urls`, `urls.primaryName` | `specs` | `[{ name, url }]`; the choice is kept in the address as `?api=`. |
| `dom_id`, `domNode` | first argument of `mount()` | A selector or an element. |
| `supportedSubmitMethods: []`, `tryItOutEnabled` | `tryIt: false` | The console is on by default and needs no "Try it out" click per endpoint. |
| `defaultModelsExpandDepth: -1` | `schemas: false` | Hides the Schemas section. |
| `persistAuthorization` | (none) | Credentials are kept for the browser tab and never written to disk. Console inputs and history are remembered unless `persist: false`. |
| `requestInterceptor` | `onRequest` | Receives `{ method, url, headers, body }`; may be async. |
| `responseInterceptor` | (none) | |
| `initOAuth({ clientId, scopes })` | `oauth: { clientId, scopes }` | PKCE is always used for the authorization code flow. |
| `oauth2RedirectUrl` | (none needed) | The page itself receives the redirect. Register the docs page's own address with your provider instead of `oauth2-redirect.html`. |
| `validatorUrl` | `lint: true` | A documentation-quality report, computed in the page; nothing is sent to a validator service. |
| `syntaxHighlight.theme` | `theme` | `'light'`, `'dark'` or `'auto'`. |
| `filter` | (built in) | The sidebar filter and the search (⌘K / Ctrl K) are always there. |
| `deepLinking` | (built in) | Every endpoint, group and schema has a link. |
| `displayRequestDuration` | (built in) | |
| `docExpansion`, `defaultModelExpandDepth`, `defaultModelRendering` | (none) | The layout is fixed: everything is one scrolling page. |
| `operationsSorter`, `tagsSorter` | (none) | Endpoints follow the order of the spec; order tags with the top-level `tags` list. |
| `withCredentials` | (none) | Cookies are sent for schemes and parameters the spec places in a cookie. |
| `showExtensions`, `showCommonExtensions` | (none) | |
| `layout`, `presets`, `plugins` | `plugins`, in part | Kagger's plugins add content under an endpoint, a response viewer, or a change to each request. They cannot replace its components or layout. Branding goes through options (`logo`, `accentColor`, `font`, `links`, `footer`). |
| `queryConfigEnabled` (`?url=`) | the standalone app's `?spec=` (or `?url=`) | Only the standalone app reads the address; an embedded page loads what you configured. |

## Addresses that change

- **OAuth redirect.** Swagger UI redirects to `oauth2-redirect.html`; Kagger redirects to the docs
  page itself. Add that address to the allowed redirect URIs of your client before switching.
- **Links to endpoints.** Swagger UI's `#/Tag/operationId` links are not understood. Kagger's are
  `#op-<operationId>`, in lower case with anything other than letters and digits turned into dashes.

## What you gain without doing anything

Code samples in eight languages, search across parameters and fields, request history and saved
collections, environments, response validation against the schema, a mock server in the browser
(`mock: true`), a "what changed" section (`previous`), and a print layout. Vendor extensions
Swagger UI ignores are used when present: `x-codeSamples` and `x-internal`.

## What you would lose

- **Custom layouts and component overrides.** Kagger's [plugins](../README.md#plugins) cover extra
  content per endpoint, response viewers and request changes, but a Swagger UI plugin that
  replaces components has no equivalent.
- **Collapsed-by-default operations.** Kagger shows the reference as one page rather than
  accordions; a very large spec is rendered lazily instead.
- **Per-model rendering switches** ("Example Value" versus "Schema" tabs): both are always shown.
