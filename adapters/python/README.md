# Kagger for FastAPI and Starlette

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

For a plain Starlette app, say where the OpenAPI document lives:
`setup_kagger(app, openapi_url="/openapi.json")`.

## Install

The package is not on PyPI yet. From a checkout of the repository:

```sh
npm install && npm run build      # builds the bundle and copies it into this package
pip install ./adapters/python
```
