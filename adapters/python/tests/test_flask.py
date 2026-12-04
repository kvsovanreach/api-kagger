import pytest
from flask import Flask

from kagger.flask import init_kagger
from helpers import assert_no_inline_script, options_of


def client(**kwargs):
    app = Flask("acme")

    @app.get("/openapi.json")
    def spec():
        return {"openapi": "3.0.3", "info": {"title": "Acme", "version": "1"}, "paths": {}}

    init_kagger(app, **kwargs)
    return app.test_client()


def test_serves_page_and_assets():
    c = client()
    page = c.get("/docs")
    assert page.status_code == 200
    assert page.mimetype == "text/html"
    html = page.get_data(as_text=True)
    assert options_of(html) == {"url": "/openapi.json"}
    assert_no_inline_script(html)
    assert 'src="/docs/kagger.js"' in html and "<title>acme reference</title>" in html
    js = c.get("/docs/kagger.js")
    assert js.status_code == 200 and js.content_type.startswith("text/javascript") and b"Kagger" in js.data
    assert c.get("/docs/kagger.css").content_type.startswith("text/css")
    assert c.get("/docs/other.js").status_code == 404
    assert c.get("/openapi.json").json["info"]["title"] == "Acme"


def test_options_path_and_script_root():
    c = client(path="reference/", openapi_url="/spec.yaml", title="Acme </script>", try_it=False, logo_layout="cobrand")
    html = c.get("/reference").get_data(as_text=True)
    options = options_of(html)
    assert options["tryIt"] is False and options["logoLayout"] == "cobrand"
    assert options["title"] == "Acme </script>" and html.count("</script>") == 1
    mounted = c.get("/reference", base_url="http://localhost/api").get_data(as_text=True)
    assert options_of(mounted)["url"] == "/api/spec.yaml" and 'src="/api/reference/kagger.js"' in mounted


def test_external_assets_and_bad_options():
    c = client(assets_url="https://cdn.example/kagger")
    assert 'src="https://cdn.example/kagger/kagger.js"' in c.get("/docs").get_data(as_text=True)
    assert c.get("/docs/kagger.js").status_code == 404
    with pytest.raises(TypeError):
        init_kagger(Flask("x"), colour="red")


def test_a_spec_of_your_own_and_a_guard():
    from flask import redirect, request

    def guard():
        user = request.headers.get("X-User")
        if user is None:
            return redirect("/login")
        return user != "blocked"

    c = client(path="/admin/docs", spec=lambda: {"openapi": "3.0.3", "info": {"title": request.headers["X-User"], "version": "1"}, "paths": {}}, guard=guard)
    page = c.get("/admin/docs", headers={"X-User": "ada"})
    assert options_of(page.get_data(as_text=True))["url"] == "/admin/docs/openapi.json"
    served = c.get("/admin/docs/openapi.json", headers={"X-User": "ada"})
    assert served.json["info"]["title"] == "ada" and served.headers["Cache-Control"] == "private, no-store"
    assert c.get("/admin/docs").headers["Location"] == "/login"
    assert c.get("/admin/docs/openapi.json", headers={"X-User": "blocked"}).status_code == 403
    assert c.get("/admin/docs/kagger.js").status_code == 200
