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

__all__ = ["setup_kagger", "render_html", "page_headers", "__version__"]
__version__ = "0.2.3"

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
    "show_version": "showVersion",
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


def page_headers(allow_framing: Any = False) -> Dict[str, str]:
    """Headers for the page itself.

    By default only pages on the same origin may show the docs in a frame: the
    console sends requests with the visitor's credentials, so another site must
    not be able to frame it and steer clicks onto it. ``allow_framing`` may be
    the origins that are allowed to (``"https://portal.example.com"``), or
    ``True`` to send no restriction.
    """
    headers = dict(SECURITY_HEADERS)
    if allow_framing is True:
        return headers
    headers["Content-Security-Policy"] = "frame-ancestors 'self'" + (f" {allow_framing}" if isinstance(allow_framing, str) else "")
    if not allow_framing:
        headers["X-Frame-Options"] = "SAMEORIGIN"
    return headers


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
    spec: Any = None,
    guard: Any = None,
    allow_framing: Any = False,
    **options: Any,
) -> None:
    """Serve the API reference at ``path``.

    Any route already registered at ``path`` (FastAPI's built-in Swagger UI at
    ``/docs``, for example) is replaced. ``openapi_url`` defaults to the app's
    own ``openapi_url``; pass it explicitly for a plain Starlette app.

    ``spec`` serves a document of your own instead, at ``<path>/openapi.json``:
    a dict, JSON or YAML text, or a function of the request returning either
    (it may be ``async``), for a document that depends on who is asking.

    ``guard`` decides who may see the page and the document. It is called with
    the request (and may be ``async``). Return nothing, or ``True``, to allow;
    ``False`` answers 403; a response object is sent as it is, for example a
    redirect to your sign-in page. Raising ``HTTPException`` works too.

    Only pages on the same origin may show the docs in a frame, unless
    ``allow_framing`` names other origins or is ``True``.

    Extra keyword arguments are Kagger options: ``theme``, ``title``, ``logo``, ``logo_layout``,
    ``accent_color``, ``default_server``, ``try_it``, ``allow_open_spec`` and
    ``oauth`` (a dict such as ``{"clientId": "...", "scopes": [...]}``).
    """
    from starlette.requests import Request
    from starlette.responses import HTMLResponse, Response

    import inspect

    path = "/" + path.strip("/")
    own_spec_path = ("" if path == "/" else path) + "/openapi.json"
    spec_url = openapi_url or (own_spec_path if spec is not None else getattr(app, "openapi_url", None))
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
    if spec is not None:
        taken.add(own_spec_path)
    app.router.routes[:] = [r for r in app.router.routes if getattr(r, "path", None) not in taken]

    async def refusal(request: Request) -> Optional[Response]:
        """What to answer instead, when the guard does not let this request through."""
        if guard is None:
            return None
        verdict = guard(request)
        if inspect.isawaitable(verdict):
            verdict = await verdict
        if verdict is None or verdict is True:
            return None
        if verdict is False:
            return Response("Forbidden", status_code=403, media_type="text/plain", headers=SECURITY_HEADERS)
        return verdict

    if spec is not None:
        async def kagger_spec(request: Request) -> Response:
            refused = await refusal(request)
            if refused is not None:
                return refused
            document = spec(request) if callable(spec) else spec
            if inspect.isawaitable(document):
                document = await document
            text = document if isinstance(document, str) else json.dumps(document)
            # It may differ from one visitor to the next, so no shared cache may keep it.
            return Response(text, media_type="application/json", headers={"Cache-Control": "private, no-store", **SECURITY_HEADERS})

        app.add_route(own_spec_path, kagger_spec, methods=["GET"], include_in_schema=False)

    async def kagger_page(request: Request) -> HTMLResponse:
        refused = await refusal(request)
        if refused is not None:
            return refused  # type: ignore[return-value]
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
            headers=page_headers(allow_framing),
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
