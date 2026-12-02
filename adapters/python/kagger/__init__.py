"""Serve the Kagger API reference from FastAPI or Starlette.

    from fastapi import FastAPI
    from kagger import setup_kagger

    app = FastAPI()
    setup_kagger(app)            # replaces the default Swagger UI at /docs
"""

import gzip
import hashlib
import json
import re
from html import escape
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

__all__ = ["setup_kagger", "render_html", "__version__"]
__version__ = "0.1.0"

_STATIC = Path(__file__).parent / "static"
_ASSETS = {
    "kagger.js": "text/javascript; charset=utf-8",
    "kagger.css": "text/css; charset=utf-8",
    # The Khmer glyphs of the typeface; the page asks for it only when it shows Khmer text.
    "kagger-khmer.css": "text/css; charset=utf-8",
    # The mark, used as the page's icon.
    "kagger.svg": "image/svg+xml",
}

# Python keyword arguments and the Kagger.mount() options they map to.
_OPTION_NAMES = {
    "theme": "theme",
    "title": "title",
    "logo": "logo",
    "logo_layout": "logoLayout",
    "accent_color": "accentColor",
    "default_server": "defaultServer",
    "try_it": "tryIt",
    "allow_open_spec": "allowOpenSpec",
    "oauth": "oauth",
    "persist": "persist",
    "schemas": "schemas",
    "confirm_requests": "confirmRequests",
    "specs": "specs",
    "feedback": "feedback",
    "edit_url": "editUrl",
    "roles": "roles",
    "show_internal": "showInternal",
    "font": "font",
    "mono_font": "monoFont",
    "radius": "radius",
    "density": "density",
    "links": "links",
    "footer": "footer",
    "mock": "mock",
    "language_switcher": "languageSwitcher",
    "graphql": "graphql",
    "locale": "locale",
    "messages": "messages",
    "pages": "pages",
    "previous": "previous",
    "lint": "lint",
    "login": "login",
    "nav_labels": "navLabels",
    "embedded": "embedded",
    "section": "section",
    "request": "request",
    "khmer_font_url": "khmerFontUrl",
}


def _script_json(value: Any) -> str:
    """JSON that is safe to place inside a <script> element."""
    return json.dumps(value).replace("<", "\\u003c")


def _read_asset(name: str) -> bytes:
    file = _STATIC / name
    if not file.is_file():
        raise RuntimeError(
            f"Kagger: {file} is missing. Run `npm run build` in the api-kagger "
            "repository (it copies the bundle here), or pass assets_url."
        )
    return file.read_bytes()


_variants: Dict[Tuple[str, bool], Tuple[bytes, str]] = {}
_ACCEPTS_GZIP = re.compile(r"(^|,)\s*gzip\s*(;\s*q=(?!0(\.0+)?\s*(,|$))[^,]*)?\s*(,|$)", re.I)

#: Sent with every page and asset, so a browser never guesses a different type.
SECURITY_HEADERS = {"X-Content-Type-Options": "nosniff"}


def asset_response(name: str, accept_encoding: Optional[str] = "", if_none_match: Optional[str] = "") -> Tuple[int, bytes, Dict[str, str]]:
    """An asset ready to send: ``(status, body, headers)``.

    The bundle is gzipped once for clients that accept it, and carries a
    validator so a repeat visit is answered with ``304`` and no body.
    """
    compressed = bool(_ACCEPTS_GZIP.search(accept_encoding or ""))
    key = (name, compressed)
    if key not in _variants:
        raw = _read_asset(name)
        tag = hashlib.sha1(raw).hexdigest()[:20] + ("-gzip" if compressed else "")
        _variants[key] = (gzip.compress(raw, 9, mtime=0) if compressed else raw, f'"{tag}"')
    body, etag = _variants[key]
    headers = {
        "Content-Type": _ASSETS[name],
        "Cache-Control": "public, max-age=0, must-revalidate",
        "ETag": etag,
        "Vary": "Accept-Encoding",
        **SECURITY_HEADERS,
    }
    if etag in [part.strip() for part in (if_none_match or "").split(",")]:
        return 304, b"", headers
    if compressed:
        headers["Content-Encoding"] = "gzip"
    return 200, body, headers


def render_html(
    *,
    url: str,
    assets_url: str = ".",
    page_title: str = "API reference",
    **options: Any,
) -> str:
    """Build the HTML page that loads Kagger and points it at ``url``."""
    unknown = sorted(set(options) - set(_OPTION_NAMES))
    if unknown:
        raise TypeError(f"Unknown Kagger option(s): {', '.join(unknown)}")
    mount: Dict[str, Any] = {"url": url}
    mount.update({_OPTION_NAMES[k]: v for k, v in options.items() if v is not None})
    assets = escape(assets_url.rstrip("/"), quote=True)
    return f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{escape(page_title)}</title>
    <link rel="icon" href="{assets}/kagger.svg" />
    <link rel="stylesheet" href="{assets}/kagger.css" />
  </head>
  <body>
    <!-- The options ride on the element, so the page has no inline script for a Content-Security-Policy to refuse. -->
    <div id="kagger" data-kagger="{escape(json.dumps(mount), quote=True)}"></div>
    <script src="{assets}/kagger.js"></script>
  </body>
</html>
"""


def setup_kagger(
    app: Any,
    path: str = "/docs",
    *,
    openapi_url: Optional[str] = None,
    page_title: Optional[str] = None,
    assets_url: Optional[str] = None,
    **options: Any,
) -> None:
    """Serve the API reference at ``path``.

    Any route already registered at ``path`` (FastAPI's built-in Swagger UI at
    ``/docs``, for example) is replaced. ``openapi_url`` defaults to the app's
    own ``openapi_url``; pass it explicitly for a plain Starlette app.

    Extra keyword arguments are Kagger options: ``theme``, ``title``, ``logo``, ``logo_layout``,
    ``accent_color``, ``default_server``, ``try_it``, ``allow_open_spec`` and
    ``oauth`` (a dict such as ``{"clientId": "...", "scopes": [...]}``).
    """
    from starlette.requests import Request
    from starlette.responses import HTMLResponse, Response

    path = "/" + path.strip("/")
    spec_url = openapi_url or getattr(app, "openapi_url", None)
    if not spec_url:
        raise ValueError(
            "Kagger needs to know where the OpenAPI document is served: pass "
            "openapi_url, or enable openapi_url on the app."
        )
    # Validate options now rather than on the first request.
    render_html(url=spec_url, **options)
    title = page_title or f"{getattr(app, 'title', 'API')} reference"
    prefix = "" if path == "/" else path

    # Kagger takes over this path: drop whatever was there (e.g. Swagger UI).
    taken = {path, f"{prefix}/kagger.js", f"{prefix}/kagger.css"}
    app.router.routes[:] = [r for r in app.router.routes if getattr(r, "path", None) not in taken]

    async def kagger_page(request: Request) -> HTMLResponse:
        # root_path is set when the app is served behind a proxy prefix.
        root = request.scope.get("root_path", "").rstrip("/")
        relative = spec_url.startswith("/")
        return HTMLResponse(
            render_html(
                url=root + spec_url if relative else spec_url,
                assets_url=assets_url or (root + prefix) or "/",
                page_title=title,
                **options,
            ),
            headers=SECURITY_HEADERS,
        )

    app.add_route(path, kagger_page, methods=["GET"], include_in_schema=False)

    if assets_url is None:
        def asset_route(name: str, media_type: str) -> None:
            async def kagger_asset(request: Request) -> Response:
                status, body, headers = asset_response(
                    name, request.headers.get("accept-encoding"), request.headers.get("if-none-match")
                )
                return Response(body, status_code=status, headers=headers)

            app.add_route(f"{prefix}/{name}", kagger_asset, methods=["GET"], include_in_schema=False)

        for asset_name, asset_type in _ASSETS.items():
            asset_route(asset_name, asset_type)
