"""Serve the Kagger API reference from Django.

    # urls.py
    from kagger.django import kagger_urls

    urlpatterns = [
        ...,
        *kagger_urls("docs/", openapi_url="/api/schema/"),
    ]

``openapi_url`` is where your OpenAPI document is served, for example the
schema view of drf-spectacular or Django Ninja.
"""

from typing import Any, List, Optional

from . import _ASSETS, SECURITY_HEADERS, asset_response, page_headers, render_html

__all__ = ["kagger_urls"]


def kagger_urls(
    route: str = "docs/",
    *,
    openapi_url: str = "/api/schema/",
    page_title: str = "API reference",
    assets_url: Optional[str] = None,
    spec: Any = None,
    guard: Any = None,
    allow_framing: Any = False,
    **options: Any,
) -> List[Any]:
    """URL patterns that serve the API reference at ``route``.

    Extra keyword arguments are Kagger options, as for
    :func:`kagger.setup_kagger`. Site-relative URLs follow the script prefix
    (``FORCE_SCRIPT_NAME`` or the WSGI mount point).

    ``spec`` serves a document of your own at ``<route>/openapi.json``: a dict,
    text, or a function of the request returning either. ``guard`` is called
    with the request before the page and the document are served: return
    nothing or ``True`` to allow, ``False`` for a 403, or a response to send
    instead. Django's own decorators work as well, for example
    ``login_required`` around the views in the returned patterns.
    """
    from django.http import HttpResponse
    from django.urls import path

    import json

    route = route.strip("/")
    prefix = f"{route}/" if route else ""
    if spec is not None:
        openapi_url = f"/{prefix}openapi.json"

    def refusal(request: Any) -> Any:
        if guard is None:
            return None
        verdict = guard(request)
        if verdict is None or verdict is True:
            return None
        if verdict is False:
            return HttpResponse("Forbidden", status=403, content_type="text/plain", headers=SECURITY_HEADERS)
        return verdict

    # Validate options now rather than on the first request.
    render_html(url=openapi_url, **options)

    def kagger_page(request: Any) -> HttpResponse:
        refused = refusal(request)
        if refused is not None:
            return refused
        root = (request.META.get("SCRIPT_NAME") or "").rstrip("/")
        html = render_html(
            url=root + openapi_url if openapi_url.startswith("/") else openapi_url,
            assets_url=assets_url or f"{root}/{route}".rstrip("/") or "/",
            page_title=page_title,
            **options,
        )
        return HttpResponse(html, content_type="text/html; charset=utf-8", headers=page_headers(allow_framing))

    patterns = [path(prefix, kagger_page, name="kagger")]
    if route:
        # Also answer without the trailing slash, whatever APPEND_SLASH says.
        patterns.append(path(route, kagger_page))

    if spec is not None:
        def kagger_spec(request: Any) -> HttpResponse:
            refused = refusal(request)
            if refused is not None:
                return refused
            document = spec(request) if callable(spec) else spec
            text = document if isinstance(document, str) else json.dumps(document)
            return HttpResponse(text, content_type="application/json", headers={"Cache-Control": "private, no-store", **SECURITY_HEADERS})

        patterns.append(path(f"{prefix}openapi.json", kagger_spec, name="kagger-spec"))

    if assets_url is None:
        def asset(name: str) -> Any:
            def kagger_asset(request: Any) -> HttpResponse:
                status, body, headers = asset_response(
                    name, request.META.get("HTTP_ACCEPT_ENCODING"), request.META.get("HTTP_IF_NONE_MATCH")
                )
                return HttpResponse(body, status=status, headers=headers)

            return kagger_asset

        patterns += [path(f"{prefix}{name}", asset(name)) for name in _ASSETS]
    return patterns
