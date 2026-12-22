# Embedding Kagger in an existing application

One page for the common case: you have an application with its own layout, sign-in and security
headers, and you want its API reference inside it. Everything here is covered at more length in the
[README](../README.md).

## 1. Get the files

`npm install api-kagger`, then copy them into a folder your application serves:

```sh
npx kagger copy-assets public/kagger
```

With Vite, `import { kaggerAssets } from 'api-kagger/vite'` and add `kaggerAssets()` to `plugins`
instead: it serves the files at `/kagger` while you develop and copies them into the build.

(They are also exported by name, such as `api-kagger/kagger.js`, and a checkout builds them into
`dist/lib/` with `npm install && npm run build`.) You need:

| File | For |
| --- | --- |
| `kagger.js` | the application (also sets `window.Kagger`) |
| `kagger.css` | styles, with the Latin typeface inside it |
| `kagger-khmer.css` | the Khmer glyphs; fetched only by pages that show Khmer text |

Keep them in one folder: your page links the first two, and `kagger.js` adds the third itself, from
the folder the others came from, when Khmer text appears. Each file starts with a comment naming its version, `Kagger.version`
reports it at run time, and `SHA256SUMS` lists checksums, so an update script can tell what it has.

On a Node backend the adapters serve all of this for you: `app.use('/docs', kagger({ … }))`.

## 2. Put it on a page

**A page of its own** (simplest; Kagger scrolls the window and uses the URL hash for links):

```html
<link rel="stylesheet" href="/static/kagger/kagger.css" />
<div data-kagger='{"url": "/openapi.json", "title": "Acme API"}'></div>
<script src="/static/kagger/kagger.js"></script>
```

**Inside one of your pages** (your layout, your router):

```html
<div id="docs" style="height: 100%"></div>
```

```js
Kagger.mount('#docs', {
  url: '/openapi.json',
  embedded: true,                 // scroll inside the box; never touch the address or the title
  onEvent: (name, detail) => {
    if (name === 'navigate' || name === 'section') router.replace(`/docs/${detail.section}`);
  },
});
```

In a React or Vue application there is a component for this: `import { Kagger } from
'api-kagger/react'` (options as props) or `'api-kagger/vue'` (`:options="{…}"`).

The box needs a height that does not depend on its content (in a grid, give its track
`minmax(0, 1fr)`, not `1fr`, and the cell `overflow: hidden`). Rules in your stylesheet that name bare elements (`main { … }`,
`nav a { … }`) also reach the elements inside Kagger, so scope them with a class.

 Pass `section: 'op-listpets'` (and `update()` it later) to move Kagger from
your own router. [`examples/embedded.html`](../examples/embedded.html) is a working dashboard with a
hash router.

## 3. Make it look like yours

```js
{
  title: 'Acme API',
  logo: '/static/logo.svg',        // or { light, dark }
  accentColor: '#b4232c',          // lightened automatically on the dark theme
  radius: 2,
  font: 'Inter, system-ui, sans-serif',
  theme: 'auto',                   // 'light' | 'dark' | 'auto'
  locale: 'km',                    // Khmer is built in; `messages` overrides any string
  navLabels: 'both',               // show paths under summaries: helps with FastAPI and Spring specs
  persist: false,                  // remember nothing between visits
}
```

To follow the visitor's choices in your own interface, listen for the `theme` and `locale` events.

## 4. A spec behind your sign-in

```js
{
  url: '/admin/api/openapi.json',
  request: { credentials: 'include' },          // send the session cookie
  onError: ({ status }) => {
    if (status === 401) location.assign('/login?next=' + encodeURIComponent(location.pathname));
  },
}
```

If the spec arrives wrapped in another response, fetch it yourself with `loadSpec: async (url) => …`
and return the document. On the server, the Python helpers take `spec=` and `guard=`, and the Node
adapter takes `spec` and `audience`, to serve a document per visitor and decide who may see it.

## 5. Your Content-Security-Policy

Nothing inline is needed when you mount from the `data-kagger` attribute or from a script file of
your own. The policy must allow:

| Directive | Needs |
| --- | --- |
| `script-src`, `style-src` | where you serve the files from (`'self'` is enough) |
| `font-src` | `data:` with `kagger.css`; or serve `kagger.linked.css` and the `fonts/` folder instead and `'self'` is enough |
| `connect-src` | the spec, the API servers the console calls, and your identity provider if visitors sign in |
| `img-src` | your logo; `blob:` if the console should preview image responses |

`'unsafe-inline'` is not needed for styles. Signing requests with a key pair needs no directive
either, only a page on `https://` or `localhost`.

## 6. What it keeps, and where

Credentials entered under Authorize stay in `sessionStorage` for the tab. Console inputs, saved
requests and history go to `localStorage` unless `persist: false`. Nothing is sent anywhere except
the requests the visitor sends.

## Checklist

- [ ] The API allows the docs page's origin (CORS), or is on the same origin.
- [ ] If visitors sign in with OAuth, the docs page's address is an allowed redirect URI.
- [ ] `tryIt: false` if the reference should be read-only.
- [ ] `allowOpenSpec` left off, so visitors cannot load other specs under your name.
