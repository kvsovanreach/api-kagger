# Kagger

A well-designed OpenAPI reference and API console. Kagger does what Swagger UI does — renders your
spec and lets people send requests from the page — with a cleaner three-pane layout, live code
samples, endpoint search and light and dark themes.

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

`mount()` returns `{ update(options), unmount() }`.

## Develop

```sh
npm install
npm run dev          # standalone app with a sample spec and a mock API
npm run build        # dist/app (standalone), dist/lib (embeddable), dist/types
npm run smoke        # browser test against the dev server (needs Chrome)
npm run smoke:embed  # browser test of the embeddable bundle
```

## Status

Kagger reads OpenAPI 3.x. The package is not published to npm yet; build it from this repository.
