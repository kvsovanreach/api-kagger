import django
import pytest
from django.conf import settings

if not settings.configured:
    settings.configure(DEBUG=True, SECRET_KEY="test", ROOT_URLCONF=__name__, ALLOWED_HOSTS=["*"], MIDDLEWARE=[], INSTALLED_APPS=[])
    django.setup()

from django.http import JsonResponse  # noqa: E402
from django.test import Client  # noqa: E402
from django.urls import path  # noqa: E402

from kagger.django import kagger_urls  # noqa: E402
from helpers import assert_no_inline_script, options_of


def own_spec(request):
    return {"openapi": "3.0.3", "info": {"title": request.headers["X-User"], "version": "1"}, "paths": {}}


def only_signed_in(request):
    from django.http import HttpResponseRedirect

    user = request.headers.get("X-User")
    if user is None:
        return HttpResponseRedirect("/login")
    return user != "blocked"


def schema(request):
    return JsonResponse({"openapi": "3.0.3", "info": {"title": "Acme", "version": "1"}, "paths": {}})


urlpatterns = [
    path("api/schema/", schema),
    *kagger_urls("docs/", openapi_url="/api/schema/", title="Acme </script>", accent_color="#e11d48"),
    *kagger_urls("reference", openapi_url="https://specs.example/acme.yaml", assets_url="https://cdn.example/kagger/", try_it=False),
    *kagger_urls("admin/docs", spec=own_spec, guard=only_signed_in),
]


def test_serves_page_with_and_without_trailing_slash():
    c = Client()
    for url in ("/docs/", "/docs"):
        page = c.get(url)
        assert page.status_code == 200, url
        assert page["Content-Type"].startswith("text/html")
    html = c.get("/docs/").content.decode()
    options = options_of(html)
    assert options["url"] == "/api/schema/" and options["accentColor"] == "#e11d48"
    assert 'src="/docs/kagger.js"' in html
    assert options["title"] == "Acme </script>" and html.count("</script>") == 1
    assert_no_inline_script(html)


def test_serves_assets():
    c = Client()
    js = c.get("/docs/kagger.js")
    assert js.status_code == 200 and js["Content-Type"].startswith("text/javascript") and b"Kagger" in js.content
    assert js["Cache-Control"] == "public, max-age=0, must-revalidate"
    assert js["ETag"] and js["X-Content-Type-Options"] == "nosniff"
    assert c.get("/docs/kagger.css")["Content-Type"].startswith("text/css")
    assert c.get("/api/schema/").json()["info"]["title"] == "Acme"


def test_external_spec_and_assets():
    c = Client()
    html = c.get("/reference/").content.decode()
    assert options_of(html)["url"] == "https://specs.example/acme.yaml" and options_of(html)["tryIt"] is False
    assert 'src="https://cdn.example/kagger/kagger.js"' in html
    assert c.get("/reference/kagger.js").status_code == 404


def test_script_prefix_and_bad_options():
    html = Client().get("/docs/", SCRIPT_NAME="/app").content.decode()
    assert options_of(html)["url"] == "/app/api/schema/" and 'src="/app/docs/kagger.js"' in html
    with pytest.raises(TypeError):
        kagger_urls(colour="red")


def test_a_spec_of_your_own_and_a_guard():
    c = Client()
    page = c.get("/admin/docs/", headers={"X-User": "ada"})
    assert options_of(page.content.decode())["url"] == "/admin/docs/openapi.json"
    served = c.get("/admin/docs/openapi.json", headers={"X-User": "ada"})
    assert served.json()["info"]["title"] == "ada" and served["Cache-Control"] == "private, no-store"
    assert c.get("/admin/docs/")["Location"] == "/login"
    assert c.get("/admin/docs/openapi.json", headers={"X-User": "blocked"}).status_code == 403
    assert c.get("/admin/docs/kagger.js").status_code == 200
