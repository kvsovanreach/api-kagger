import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.applications import Starlette

from kagger import render_html, setup_kagger


def make_app(**kwargs):
    app = FastAPI(title="Acme API")

    @app.get("/items/{item_id}")
    def read_item(item_id: int):
        return {"item_id": item_id}

    setup_kagger(app, **kwargs)
    return TestClient(app)


def test_replaces_swagger_ui_at_docs():
    res = make_app().get("/docs")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/html")
    assert "Kagger.mount('#kagger', {\"url\": \"/openapi.json\"})" in res.text
    assert "swagger-ui" not in res.text
    assert "<title>Acme API reference</title>" in res.text


def test_serves_bundled_assets():
    client = make_app()
    js = client.get("/docs/kagger.js")
    assert js.status_code == 200
    assert js.headers["content-type"].startswith("text/javascript")
    assert "Kagger" in js.text
    css = client.get("/docs/kagger.css")
    assert css.status_code == 200
    assert css.headers["content-type"].startswith("text/css")
    assert 'href="/docs/kagger.css"' in client.get("/docs").text


def test_docs_routes_stay_out_of_the_schema_and_app_still_works():
    client = make_app()
    paths = client.get("/openapi.json").json()["paths"]
    assert list(paths) == ["/items/{item_id}"]
    assert client.get("/items/7").json() == {"item_id": 7}


def test_custom_path_and_options():
    client = make_app(path="reference/", title="Acme </script>", accent_color="#e11d48", try_it=False)
    html = client.get("/reference").text
    assert 'src="/reference/kagger.js"' in html
    assert '"accentColor": "#e11d48"' in html and '"tryIt": false' in html
    assert "</script>\"" not in html and "\\u003c/script>" in html
    # Swagger UI is left alone when Kagger lives elsewhere.
    assert "swagger-ui" in client.get("/docs").text


def test_external_assets_url_registers_no_asset_routes():
    client = make_app(assets_url="https://cdn.example/kagger/")
    assert 'src="https://cdn.example/kagger/kagger.js"' in client.get("/docs").text
    assert client.get("/docs/kagger.js").status_code == 404


def test_respects_root_path_behind_a_proxy():
    app = FastAPI(root_path="/api")
    setup_kagger(app)
    html = TestClient(app, root_path="/api").get("/docs").text
    assert '"url": "/api/openapi.json"' in html
    assert 'src="/api/docs/kagger.js"' in html


def test_starlette_needs_an_openapi_url():
    with pytest.raises(ValueError):
        setup_kagger(Starlette())
    app = Starlette()
    setup_kagger(app, openapi_url="/schema.yaml")
    assert '"url": "/schema.yaml"' in TestClient(app).get("/docs").text


def test_unknown_options_are_rejected_at_setup():
    with pytest.raises(TypeError):
        setup_kagger(FastAPI(), colour="red")
    assert '"theme": "dark"' in render_html(url="/x", theme="dark")


def test_assets_are_compressed_and_revalidated():
    import gzip

    client = make_app()
    plain = client.get("/docs/kagger.js", headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in plain.headers
    assert plain.headers["x-content-type-options"] == "nosniff"

    # Ask for the raw bytes: the test client would otherwise unpack them.
    with client.stream("GET", "/docs/kagger.js", headers={"Accept-Encoding": "br;q=0, gzip"}) as packed:
        raw = b"".join(packed.iter_raw())
        assert packed.headers["content-encoding"] == "gzip"
        assert packed.headers["vary"] == "Accept-Encoding"
        etag = packed.headers["etag"]
    assert len(raw) < len(plain.content) / 2
    assert gzip.decompress(raw) == plain.content
    assert etag != plain.headers["etag"]

    again = client.get("/docs/kagger.js", headers={"Accept-Encoding": "gzip", "If-None-Match": etag})
    assert again.status_code == 304 and again.content == b""
    refused = client.get("/docs/kagger.js", headers={"Accept-Encoding": "gzip;q=0"})
    assert "content-encoding" not in refused.headers
    assert client.get("/docs").headers["x-content-type-options"] == "nosniff"
