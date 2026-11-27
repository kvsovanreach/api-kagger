"""Serve the Kagger API reference from Flask.

    from flask import Flask
    from kagger.flask import init_kagger

    app = Flask(__name__)
    init_kagger(app, openapi_url="/openapi.json")   # docs at /docs
"""

from typing import Any, Optional

from . import _ASSETS, _read_asset, render_html

__all__ = ["init_kagger"]


def init_kagger(
    app: Any,
    path: str = "/docs",
    *,
    openapi_url: str = "/openapi.json",
    page_title: Optional[str] = None,
    assets_url: Optional[str] = None,
    **options: Any,
) -> None:
    """Register the API reference on a Flask app (or blueprint) at ``path``.

    ``openapi_url`` is where your OpenAPI document is served; a site-relative
    URL follows the app's ``APPLICATION_ROOT`` / script root. Extra keyword
    arguments are Kagger options, as for :func:`kagger.setup_kagger`.
    """
    from flask import Blueprint, Response, request

    path = "/" + path.strip("/")
    prefix = "" if path == "/" else path
    # Validate options now rather than on the first request.
    render_html(url=openapi_url, **options)
    name = "kagger" + prefix.replace("/", "_")
    blueprint = Blueprint(name, __name__)

    @blueprint.route(path)
    def kagger_page() -> Response:
        root = request.script_root.rstrip("/")
        html = render_html(
            url=root + openapi_url if openapi_url.startswith("/") else openapi_url,
            assets_url=assets_url or (root + prefix) or "/",
            page_title=page_title or f"{app.name} reference",
            **options,
        )
        return Response(html, mimetype="text/html")

    if assets_url is None:
        @blueprint.route(f"{prefix}/<any(\"kagger.js\", \"kagger.css\"):name>")
        def kagger_asset(name: str) -> Response:
            response = Response(_read_asset(name), content_type=_ASSETS[name])
            response.headers["Cache-Control"] = "public, max-age=3600"
            return response

    app.register_blueprint(blueprint)
