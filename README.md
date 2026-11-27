# Kagger

A well-designed OpenAPI reference and API console. Kagger does what Swagger UI does — renders your
spec and lets people send requests from the page — with a cleaner three-pane layout, live code
samples, endpoint search and light and dark themes.

## What it does

- Three-pane reference: endpoints grouped by tag, documentation, and a sticky request/response panel.
- **Try it** console with parameter and body forms, file uploads, and previews or downloads for
  image and binary responses.
- Response validation: each live response is checked against the documented status, content type
  and schema, and any differences are listed.
- Live code samples that follow what you type, in cURL, JavaScript, Python, Go, Java, PHP, Ruby and C#.
- Authorize dialog for API keys, bearer and basic auth, and OAuth 2 sign-in flows.
- Environments: the spec's servers plus your own base URLs, each with its own credentials.
- Remembers what you typed and keeps a history of sent requests, in your browser only.
- Schemas with nested fields, `oneOf`/`anyOf` variants, named examples, callbacks and webhooks.
- Full-text search (⌘K) across endpoints, parameters, fields and schemas; copyable deep links,
  light and dark themes, and lazy rendering for large specs.
- Accessible: keyboard operable throughout, screen-reader labels, and WCAG AA contrast in both themes.

## Embed it

Build the bundle (`npm run build`), serve the two files from `dist/lib`, and mount it on a page:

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
so give it a dedicated page.

### Options

| Option          | Type                          | Default  | What it does                                                    |
| --------------- | ----------------------------- | -------- | --------------------------------------------------------------- |
| `url`           | `string`                      |          | URL of an OpenAPI document (JSON or YAML).                      |
| `spec`          | `object \| string`            |          | The document itself. Takes precedence over `url`.               |
| `theme`         | `'light' \| 'dark' \| 'auto'` | `'auto'` | `auto` follows the visitor's saved choice, then their system.   |
| `allowOpenSpec` | `boolean`                     | `false`  | Show an "Open spec" button so visitors can load other documents. |
| `title`         | `string`                      | `Kagger` | Name shown in the top bar.                                      |
| `logo`          | `string`                      |          | URL of a logo image, replacing the Kagger mark.                 |
| `accentColor`   | `string \| { light, dark }`   |          | Brand colour for buttons, links and highlights.                 |
| `defaultServer` | `string \| number`            | `0`      | Server selected on load: a URL or an index into `servers`.      |
| `tryIt`         | `boolean`                     | `true`   | Set to `false` for read-only docs with no request console.      |
| `oauth`         | `{ clientId?, scopes? }`      |          | Defaults for the OAuth 2 sign-in form.                          |
| `persist`       | `boolean`                     | `true`   | Remember console inputs and request history in the browser.     |
| `schemas`       | `boolean`                     | `true`   | Show the Schemas section listing the spec's named models.       |

### OAuth 2

For `oauth2` security schemes the Authorize dialog can fetch a token itself: authorization code
(with PKCE) and implicit flows open the provider in a popup; client credentials and password flows
call the token endpoint directly. Register the docs page's own URL (shown in the dialog) as the
redirect URL with your provider, and make sure the token endpoint allows cross-origin requests from
the docs page. Pasting a token still works for everything else, including OpenID Connect.

`mount()` returns `{ update(options), unmount() }`.

## Static docs from the command line

```sh
kagger build openapi.yaml -o docs      # a folder you can host anywhere (GitHub Pages, S3, …)
kagger build openapi.yaml --single-file  # everything in one index.html
kagger serve openapi.yaml              # local preview; edits to the file show on refresh
```

The spec is inlined into the page, together with any files it references, so the output also works
when opened straight from disk.
`--title`, `--logo`, `--accent`, `--theme`, `--server` and `--no-try-it` customise it; run
`kagger --help` for the full list. From a checkout, run it as `node bin/kagger.mjs`.

## Framework adapters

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

The middleware serves the page, `kagger.js` and `kagger.css` itself, so there is nothing to copy.
It accepts every option above, plus:

| Option      | What it does                                                                     |
| ----------- | -------------------------------------------------------------------------------- |
| `spec`      | The document, or a function returning it (called per request).                   |
| `pageTitle` | The page's `<title>`.                                                            |
| `assetsUrl` | Load `kagger.js` and `kagger.css` from this URL instead of the bundled copies.   |
| `basePath`  | Where the docs live when used as a plain `http` handler: `createServer(kagger({ spec, basePath: '/docs' }))`. |

CommonJS works as well: `const { kagger } = require('api-kagger/express')`.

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

```python
from fastapi import FastAPI
from kagger import setup_kagger

app = FastAPI(title="Acme API")
setup_kagger(app)  # replaces the built-in Swagger UI at /docs
```

Options are keyword arguments in snake case (`accent_color="#e11d48"`, `try_it=False`, …). See
[adapters/python](adapters/python/README.md) for installation and the full list.

### Spring Boot

Add the starter and open `/docs`. It reads the document from `/v3/api-docs`, where springdoc-openapi
publishes it, and is configured through `kagger.*` properties. See
[adapters/spring](adapters/spring/README.md).

## Develop

```sh
npm install
npm run dev          # standalone app with a sample spec and a mock API
npm run build        # dist/app (standalone), dist/lib (embeddable), dist/types
npm test             # unit tests; also runs the generated code samples in every language installed
npm run smoke        # browser test against the dev server (needs Chrome)
npm run smoke:embed  # browser test of the embeddable bundle
npm run a11y         # accessibility audit (axe plus keyboard checks) against the dev server
npm run test:adapters  # Node adapter tests (after a build)
npm run test:cli     # command-line tests (after a build, needs Chrome)
```

## Status

Kagger reads OpenAPI 3.x and Swagger 2.0 (converted on load), including specs split across files
or URLs with external `$ref`s. The package is not published to npm
yet; build it from this repository.
