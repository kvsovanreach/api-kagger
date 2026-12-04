import base64
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from fastapi import FastAPI
from fastapi.testclient import TestClient

from kagger import setup_kagger
from kagger.auth import TokenError, TokenVerifier, roles_of, token_guard


def b64(value) -> str:
    raw = value if isinstance(value, bytes) else json.dumps(value).encode()
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def number(value: int) -> str:
    return b64(value.to_bytes((value.bit_length() + 7) // 8, "big"))


KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
STRANGER = rsa.generate_private_key(public_exponent=65537, key_size=2048)
SMALL = rsa.generate_private_key(public_exponent=65537, key_size=1024)


def jwk(key, kid):
    public = key.public_key().public_numbers()
    return {"kty": "RSA", "kid": kid, "use": "sig", "n": number(public.n), "e": number(public.e)}


@pytest.fixture(scope="module")
def issuer():
    requests = {"keys": 0}

    class Provider(BaseHTTPRequestHandler):
        def do_GET(self):
            origin = f"http://127.0.0.1:{self.server.server_port}"
            if self.path == "/realms/acme/.well-known/openid-configuration":
                body = {"issuer": origin + "/realms/acme", "jwks_uri": origin + "/keys"}
            elif self.path == "/keys":
                requests["keys"] += 1
                body = {"keys": [jwk(KEY, "r1"), jwk(SMALL, "weak")]}
            else:
                self.send_response(404)
                self.end_headers()
                return
            data = json.dumps(body).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Provider)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/realms/acme"
    url_and_counts = (url, requests)
    yield url_and_counts
    server.shutdown()


def token(issuer_url, claims=None, *, alg="RS256", kid="r1", key=KEY, digest=hashes.SHA256()):
    body = {"iss": issuer_url, "exp": time.time() + 300, "aud": "api-docs", "azp": "docs-page", "sub": "u_1", "realm_access": {"roles": ["support"]}}
    body.update(claims or {})
    signed = f"{b64({'alg': alg, 'kid': kid, 'typ': 'JWT'})}.{b64(body)}"
    signature = b"" if alg == "none" else key.sign(signed.encode(), padding.PKCS1v15(), digest)
    return f"{signed}.{b64(signature)}"


def test_accepts_a_valid_token_and_reads_its_roles(issuer):
    url, counts = issuer
    verifier = TokenVerifier(url, audience="api-docs", client_id="docs-page")
    claims = verifier.verify("Bearer " + token(url, {"resource_access": {"docs-page": {"roles": ["editor"]}}}))
    assert claims["sub"] == "u_1" and verifier.roles(claims) == ["support", "editor"]
    assert verifier.verify(token(url, alg="RS512", digest=hashes.SHA512()))["sub"] == "u_1"
    verifier.verify(token(url))
    assert counts["keys"] == 1  # fetched once and kept
    assert roles_of({"groups": "a, b", "app": {"perms": ["x"]}}, roles_claim="app.perms") == ["x"]


@pytest.mark.parametrize(
    "name, make, status, word",
    [
        ("expired", lambda u: token(u, {"exp": time.time() - 120}), 401, "expired"),
        ("not yet valid", lambda u: token(u, {"nbf": time.time() + 600}), 401, "not valid yet"),
        ("another issuer", lambda u: token(u, {"iss": "https://evil.example/realms/acme"}), 401, "different issuer"),
        ("another audience", lambda u: token(u, {"aud": "billing", "azp": "billing-page"}), 403, "different audience"),
        ("signed by someone else", lambda u: token(u, key=STRANGER), 401, "signature"),
        ("unsigned", lambda u: token(u, alg="none"), 401, "not accepted"),
        ("HMAC", lambda u: token(u, alg="HS256"), 401, "not accepted"),
        ("unknown key", lambda u: token(u, kid="rotated-away"), 401, "does not list"),
        ("a 1024-bit key", lambda u: token(u, kid="weak", key=SMALL), 401, "signature"),
        ("not a token", lambda u: "not.a.jwt", 401, "well-formed"),
        ("nothing", lambda u: "", 401, "No token"),
    ],
)
def test_refuses(issuer, name, make, status, word):
    url, _ = issuer
    with pytest.raises(TokenError) as refused:
        TokenVerifier(url, audience="api-docs").verify(make(url))
    assert refused.value.status == status and word in str(refused.value), name


def test_refuses_changed_claims_and_other_curves(issuer):
    url, _ = issuer
    head, _, signature = token(url).split(".")
    forged = f"{head}.{b64({'iss': url, 'exp': time.time() + 300, 'aud': 'api-docs', 'realm_access': {'roles': ['admin']}})}.{signature}"
    with pytest.raises(TokenError, match="signature"):
        TokenVerifier(url).verify(forged)
    curve = ec.generate_private_key(ec.SECP256R1())
    signed = f"{b64({'alg': 'ES256', 'kid': 'r1'})}.{b64({'iss': url, 'exp': time.time() + 300})}"
    with pytest.raises(TokenError, match="not accepted"):
        TokenVerifier(url).verify(f"{signed}.{b64(curve.sign(signed.encode(), ec.ECDSA(hashes.SHA256())))}")
    assert serialization  # imported for parity with other suites


def test_guards_the_document_and_leaves_the_page_open(issuer):
    url, _ = issuer

    def spec(request):
        who = request.state.kagger
        return {"openapi": "3.0.3", "info": {"title": who["claims"]["sub"], "version": ",".join(who["roles"])}, "paths": {}}

    app = FastAPI()
    setup_kagger(app, "/docs", spec=spec, guard=token_guard(url, audience="api-docs"))
    client = TestClient(app)
    assert client.get("/docs").status_code == 200  # the shell, where the visitor signs in
    denied = client.get("/docs/openapi.json")
    assert denied.status_code == 401 and denied.headers["www-authenticate"].startswith('Bearer error="invalid_token"')
    assert client.get("/docs/openapi.json", headers={"Authorization": "Bearer " + token(url, {"aud": "other", "azp": "other"})}).status_code == 403
    served = client.get("/docs/openapi.json", headers={"Authorization": "Bearer " + token(url)})
    assert served.status_code == 200 and served.json()["info"] == {"title": "u_1", "version": "support"}
