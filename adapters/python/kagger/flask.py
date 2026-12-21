"""Serve the Kagger API reference from Flask.

    from flask import Flask
    from kagger.flask import init_kagger

    app = Flask(__name__)
    init_kagger(app, openapi_url="/openapi.json")   # docs at /docs
"""

from typing import Any, Optional

from . import SECURITY_HEADERS, asset_response, page_headers, render_html

__all__ = ["init_kagger"]


def init_kagger(
    app: Any,
    path: str = "/docs",
    *,
    openapi_url: str = "/openapi.json",
    page_title: Optional[str] = None,
    assets_url: Optional[str] = None,
    spec: Any = None,
    guard: Any = None,
    allow_framing: Any = False,
    **options: Any,
) -> None:
    """Register the API reference on a Flask app (or blueprint) at ``path``.

    ``openapi_url`` is where your OpenAPI document is served; a site-relative
    URL follows the app's ``APPLICATION_ROOT`` / script root. Extra keyword
    arguments are Kagger options, as for :func:`kagger.setup_kagger`.

    ``spec`` serves a document of your own at ``<path>/openapi.json``: a dict,
    text, or a function returning either (it can read ``flask.request``).
    ``guard`` is called before the page and the document are served: return
    nothing or ``True`` to allow, ``False`` for a 403, or a response to send
    instead (a redirect to your sign-in, say).
    """
    from flask import Blueprint, Response, request

    import json

    path = "/" + path.strip("/")
    prefix = "" if path == "/" else path
    if spec is not None:
        openapi_url = f"{prefix}/openapi.json"
    # Validate options now rather than on the first request.
    render_html(url=openapi_url, **options)

    def refusal() -> Any:
        if guard is None:
            return None
        verdict = guard()
        if verdict is None or verdict is True:
            return None
        if verdict is False:
            return Response("Forbidden", status=403, mimetype="text/plain", headers=SECURITY_HEADERS)
        return verdict
    name = "kagger" + prefix.replace("/", "_")
    blueprint = Blueprint(name, __name__)

    @blueprint.route(path)
    def kagger_page() -> Response:
        refused = refusal()
        if refused is not None:
            return refused
        root = request.script_root.rstrip("/")
        html = render_html(
            url=root + openapi_url if openapi_url.startswith("/") else openapi_url,
            assets_url=assets_url or (root + prefix) or "/",
            page_title=page_title or f"{app.name} reference",
            **options,
        )
        return Response(html, mimetype="text/html", headers=page_headers(allow_framing))

    if spec is not None:
        @blueprint.route(f"{prefix}/openapi.json")
        def kagger_spec() -> Response:
            refused = refusal()
            if refused is not None:
                return refused
            document = spec() if callable(spec) else spec
            text = document if isinstance(document, str) else json.dumps(document)
            return Response(text, mimetype="application/json", headers={"Cache-Control": "private, no-store", **SECURITY_HEADERS})

    if assets_url is None:
        @blueprint.route(f"{prefix}/<any(\"kagger.js\", \"kagger.css\", \"kagger-khmer.css\", \"kagger.svg\"):name>")
        def kagger_asset(name: str) -> Response:
            status, body, headers = asset_response(
                name, request.headers.get("Accept-Encoding"), request.headers.get("If-None-Match")
            )
            return Response(body, status=status, headers=headers)

    app.register_blueprint(blueprint)
