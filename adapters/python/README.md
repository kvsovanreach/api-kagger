# Kagger for Python web frameworks

One package, with an integration each for FastAPI and Starlette, Flask, and Django. It has no hard
dependencies; each integration imports its framework when you use it.

## Flask

```python
from flask import Flask
from kagger.flask import init_kagger

app = Flask(__name__)
init_kagger(app, openapi_url="/openapi.json")   # docs at /docs
```

`openapi_url` is where your OpenAPI document is served (for example by flask-smorest, APIFlask or
your own route). `init_kagger(app, "/reference", ...)` serves it elsewhere.

## Django (and Django REST framework)

```python
# urls.py
from kagger.django import kagger_urls

urlpatterns = [
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),  # drf-spectacular
    *kagger_urls("docs/", openapi_url="/api/schema/"),
]
```

Both take the same keyword options as the FastAPI integration below (`title`, `logo`,
`accent_color`, `try_it`, …), plus `page_title` and `assets_url`, and both follow the script prefix
when the app is mounted under one.

## FastAPI and Starlette

```python
from fastapi import FastAPI
from kagger import setup_kagger

app = FastAPI(title="Acme API")
setup_kagger(app)  # replaces the built-in Swagger UI at /docs
```

Options:

```python
setup_kagger(
    app,
    "/reference",            # where to serve it (default "/docs")
    title="Acme API",        # name in the top bar
    logo="/static/logo.svg",
    logo_layout="cobrand",   # show "Kagger × your logo" instead of replacing the mark
    accent_color="#e11d48",
    theme="dark",            # "light", "dark" or "auto"
    try_it=False,            # read-only docs
    default_server="https://staging.acme.dev",
)
```

Every option:

| Argument          | Default        | What it does                                                        |
| ----------------- | -------------- | ------------------------------------------------------------------- |
| `path`            | `"/docs"`      | Where the page is served. A route already there is replaced.        |
| `openapi_url`     | the app's own  | Where the OpenAPI document is served.                               |
| `page_title`      | app title      | The page's `<title>`.                                               |
| `spec`            |                | A document of your own to serve and show; see below.                |
| `guard`           |                | Decides who may see the page and the document; see below.           |
| `assets_url`      | bundled copies | Load `kagger.js`, `kagger.css` and `kagger-khmer.css` from this URL instead. |
| `title`           | `"Kagger"`     | Name in the top bar.                                                |
| `logo`            |                | Logo URL, or `{"light": ..., "dark": ...}` for one per theme.       |
| `logo_layout`     | `"replace"`    | `"cobrand"` keeps the Kagger mark and name and adds yours after "×". |
| `accent_color`    |                | Brand colour, or `{"light": ..., "dark": ...}`.                     |
| `theme`           | `"auto"`       | `"light"`, `"dark"` or `"auto"`.                                    |
| `default_server`  | first server   | Server selected on load: a URL or an index.                         |
| `try_it`          | `True`         | `False` for read-only docs with no request console.                 |
| `schemas`         | `True`         | `False` hides the Schemas section.                                  |
| `persist`         | `True`         | `False` stops remembering inputs and history in the browser.        |
| `confirm_requests`| DELETE asks    | `False`, or `{"methods": [...], "servers": [...]}`; see the main README. |
| `oauth`           |                | Sign-in defaults, e.g. `{"clientId": "...", "scopes": ["read"]}`.   |
| `allow_open_spec` | `False`        | Show an "Open spec" button for loading other documents.             |
| `locale`, `messages` | `"en"`      | Interface language (`"km"` for Khmer) and translation overrides.    |
| `specs`           |                | Several APIs with a switcher: `[{"name": ..., "url": ...}, ...]`.   |
| `pages`           |                | Markdown guide pages: `[{"title": ..., "content": ...}, ...]`.      |
| `previous`        |                | URL of the previous spec version, to show what changed.             |
| `lint`            | `False`        | Show the spec health report in the page; a dict chooses a preset and rules. |
| `roles`, `show_internal` |         | Show endpoints restricted with `x-kagger-roles` to these roles, and ones marked `x-internal`. |
| `login`           |                | Let visitors sign in to the docs: `{"issuer": ..., "clientId": ..., "required": True}`. |
| `feedback`        |                | A URL that "Was this helpful?" answers are POSTed to.               |
| `edit_url`        |                | Template for an "Edit this endpoint" link.                          |
| `font`, `mono_font`, `radius`, `density` | | Typeface, corner radius and `"compact"` spacing.            |
| `links`, `footer` |                | Links in the top bar, and Markdown at the bottom of the page.       |
| `mock`            | `False`        | Offer a mock server that answers in the browser from the spec's examples. |
| `language_switcher` | `False`      | Let visitors choose the interface language.                         |
| `graphql`         |                | URL of a GraphQL endpoint to document by introspection.             |
| `khmer_font_url`  | beside the CSS | Where the Khmer glyphs are loaded from; `False` never loads them.   |

The bundle is sent gzipped, with an `ETag`, so repeat visits cost a `304`.

To withhold endpoints from some visitors, filter the document where your app serves it; the page
option `roles` only hides them:

```python
from kagger.filter import filter_spec

visible = filter_spec(document, roles=["support"], show_internal=False)
```

It removes the hidden operations together with the schemas, parameters, responses and tags only
they used, and returns a copy. Combine it with `spec=` and `guard=` below to serve each visitor
their own document.

## A document of your own, and who may see it

By default the page shows the app's own OpenAPI document. `spec` serves another one at
`<path>/openapi.json`: a dict, JSON or YAML text, or a function of the request (it may be `async`)
when the document depends on who is asking. `guard` runs before the page and the document are
served.

```python
from starlette.responses import RedirectResponse

def guard(request):
    user = request.session.get("user")
    if user is None:
        return RedirectResponse(f"/login?next={request.url.path}")   # a response is sent as it is
    return user["is_admin"]                                           # False answers 403

async def spec(request):
    document = await load_admin_openapi()
    return document            # filter it for this user here, if you need to

setup_kagger(app, "/admin/docs", spec=spec, guard=guard, title="Admin API")
```

To require a valid access token from your identity provider, use the guard that ships with the
package. It checks the signature against the provider's published keys, the issuer, the expiry and
(when given) the audience, with nothing extra to install:

```python
from kagger.auth import token_guard

def spec(request):
    roles = request.state.kagger["roles"]        # what the verified token says
    return filter_for(roles, load_openapi())

setup_kagger(app, "/docs", spec=spec, guard=token_guard("https://id.example.com/realms/acme", audience="api-docs"),
             login={"issuer": "https://id.example.com/realms/acme", "clientId": "api-docs", "required": True})
```

The page stays reachable so that visitors can sign in on it; the document answers `401` without a
valid token. RSA-signed tokens (RS256, RS384, RS512) are supported.

Always pass `audience=`. Without it, any token your identity provider issued is accepted,
including one meant for a different application in the same realm or tenant.

Only pages on the same origin may show the docs in a frame. `allow_framing="https://portal.example.com"`
names another origin that may; `allow_framing=True` sends no restriction.

The script and stylesheets are not behind the guard: they are the same public files for everyone.
Flask (`init_kagger(app, spec=…, guard=…)`, both called without arguments; read `flask.request`)
and Django (`kagger_urls("docs/", spec=…, guard=…)`, both called with the request) work the same way.

Unknown arguments raise `TypeError` when `setup_kagger` is called, not on the first request.
Behind a proxy that strips a prefix, set the app's `root_path`; the page's links follow it.

For a plain Starlette app, say where the OpenAPI document lives:
`setup_kagger(app, openapi_url="/openapi.json")`.

## Install

```sh
pip install api-kagger
```

The package is `api-kagger`; it is imported as `kagger`. It has no dependencies of its own: each
helper imports its framework when you use it.

To work on it from a checkout of the repository instead:

```sh
npm install && npm run build      # builds the bundle and copies it into this package
pip install ./adapters/python
```
