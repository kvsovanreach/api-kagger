"""Check, on the server, the access token a visitor signed in with.

    from kagger import setup_kagger
    from kagger.auth import token_guard

    setup_kagger(app, spec=load_spec, guard=token_guard(issuer="https://id.example.com/realms/acme"))

A token is accepted when it is a JWT signed by the identity provider (checked
against the keys the provider publishes), issued by the expected issuer,
still valid and, when asked, meant for the expected audience.

There is nothing to install: RSA signatures (RS256, RS384, RS512, which is
what Keycloak, Auth0, Entra ID and Okta issue by default) are verified with
the standard library. Tokens signed any other way are refused.
"""

import base64
import hashlib
import hmac
import json
import threading
import time
import urllib.request
from typing import Any, Callable, Dict, Iterable, List, Optional, Union

__all__ = ["TokenError", "TokenVerifier", "token_guard", "roles_of"]

_HASHES = {"RS256": hashlib.sha256, "RS384": hashlib.sha384, "RS512": hashlib.sha512}
# The fixed bytes that precede the digest inside a PKCS#1 v1.5 signature (RFC 8017, section 9.2).
_DIGEST_INFO = {
    "RS256": bytes.fromhex("3031300d060960864801650304020105000420"),
    "RS384": bytes.fromhex("3041300d060960864801650304020205000430"),
    "RS512": bytes.fromhex("3051300d060960864801650304020305000440"),
}


class TokenError(Exception):
    """Why a token was refused. ``status`` is the HTTP status to answer with."""

    def __init__(self, message: str, status: int = 401) -> None:
        super().__init__(message)
        self.status = status


def _unpad(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _decode(part: str) -> Dict[str, Any]:
    try:
        value = json.loads(_unpad(part))
    except Exception:
        raise TokenError("The token is not a well-formed JWT.") from None
    if not isinstance(value, dict):
        raise TokenError("The token is not a well-formed JWT.")
    return value


def _get_json(url: str, timeout: float) -> Dict[str, Any]:
    if not url.startswith(("http://", "https://")):
        raise TokenError("The identity provider's address is not an http(s) URL.", 503)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"Accept": "application/json"}), timeout=timeout) as response:
            return json.loads(response.read())
    except Exception as error:
        raise TokenError(f"The identity provider could not be reached at {url} ({error}).", 503) from None


def _rsa_verify(algorithm: str, key: Dict[str, Any], message: bytes, signature: bytes) -> bool:
    """RSASSA-PKCS1-v1_5 verification: rebuild the expected block and compare it with the signature's."""
    n = int.from_bytes(_unpad(key["n"]), "big")
    e = int.from_bytes(_unpad(key["e"]), "big")
    size = (n.bit_length() + 7) // 8
    if len(signature) != size or n.bit_length() < 2048:
        return False
    given = int.from_bytes(signature, "big")
    if given >= n:
        return False
    block = pow(given, e, n).to_bytes(size, "big")
    digest = _DIGEST_INFO[algorithm] + _HASHES[algorithm](message).digest()
    expected = b"\x00\x01" + b"\xff" * (size - len(digest) - 3) + b"\x00" + digest
    return hmac.compare_digest(block, expected)


def roles_of(claims: Dict[str, Any], client_id: Optional[str] = None, roles_claim: Union[str, Iterable[str], None] = None) -> List[str]:
    """Roles in the places providers put them: Keycloak's two, then ``roles`` and ``groups``."""
    found: List[str] = []

    def add(value: Any) -> None:
        items = value if isinstance(value, list) else value.replace(",", " ").split() if isinstance(value, str) else []
        for role in items:
            if isinstance(role, str) and role and role not in found:
                found.append(role)

    def dig(path: str) -> Any:
        at: Any = claims
        for key in path.split("."):
            at = at.get(key) if isinstance(at, dict) else None
        return at

    if roles_claim:
        for path in [roles_claim] if isinstance(roles_claim, str) else roles_claim:
            add(dig(path))
    else:
        add((claims.get("realm_access") or {}).get("roles"))
        if client_id:
            add(((claims.get("resource_access") or {}).get(client_id) or {}).get("roles"))
        add(claims.get("roles"))
        add(claims.get("groups"))
    return found


class TokenVerifier:
    """Verifies tokens from one identity provider. Its keys are fetched once and kept."""

    def __init__(
        self,
        issuer: str,
        *,
        audience: Union[str, Iterable[str], None] = None,
        jwks_uri: Optional[str] = None,
        client_id: Optional[str] = None,
        roles_claim: Union[str, Iterable[str], None] = None,
        clock_tolerance: float = 30,
        timeout: float = 10,
    ) -> None:
        self.issuer = issuer.rstrip("/")
        if not self.issuer:
            raise ValueError("Token verification needs the identity provider's issuer URL.")
        self.audiences = None if audience is None else [audience] if isinstance(audience, str) else list(audience)
        self.jwks_uri = jwks_uri
        self.client_id = client_id
        self.roles_claim = roles_claim
        self.clock_tolerance = clock_tolerance
        self.timeout = timeout
        self._keys: Optional[List[Dict[str, Any]]] = None
        self._loaded = 0.0
        self._lock = threading.Lock()

    def _load(self) -> None:
        uri = self.jwks_uri or _get_json(f"{self.issuer}/.well-known/openid-configuration", self.timeout).get("jwks_uri")
        if not isinstance(uri, str):
            raise TokenError("The identity provider did not say where its keys are.", 503)
        keys = _get_json(uri, self.timeout).get("keys")
        self._keys = keys if isinstance(keys, list) else []
        self._loaded = time.time()

    def _key(self, header: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        def match() -> Optional[Dict[str, Any]]:
            for key in self._keys or []:
                if key.get("kty") == "RSA" and key.get("use", "sig") == "sig" and ("kid" not in header or key.get("kid") == header["kid"]):
                    return key
            return None

        with self._lock:
            if self._keys is None:
                self._load()
            key = match()
            # Providers rotate keys: look again for an unknown one, but not on every bad token.
            if key is None and time.time() - self._loaded > 60:
                self._load()
                key = match()
            return key

    def verify(self, token: Optional[str]) -> Dict[str, Any]:
        """Return the token's claims, or raise :class:`TokenError`. Accepts a bare token or an ``Authorization`` header."""
        raw = (token or "").strip()
        if raw[:7].lower() == "bearer ":
            raw = raw[7:].strip()
        if not raw:
            raise TokenError("No token was sent.")
        parts = raw.split(".")
        if len(parts) != 3:
            raise TokenError("The token is not a well-formed JWT.")
        header, claims = _decode(parts[0]), _decode(parts[1])
        algorithm = header.get("alg")
        if algorithm not in _HASHES:
            raise TokenError(f'Tokens signed with "{algorithm}" are not accepted.')
        key = self._key(header)
        if key is None:
            raise TokenError("The token was signed with a key the identity provider does not list.")
        try:
            valid = _rsa_verify(algorithm, key, f"{parts[0]}.{parts[1]}".encode(), _unpad(parts[2]))
        except Exception:
            valid = False
        if not valid:
            raise TokenError("The token's signature is not valid.")

        now = time.time()
        if str(claims.get("iss", "")).rstrip("/") != self.issuer:
            raise TokenError("The token comes from a different issuer.")
        expires = claims.get("exp")
        if not isinstance(expires, (int, float)) or expires + self.clock_tolerance < now:
            raise TokenError("The token has expired.")
        starts = claims.get("nbf")
        if isinstance(starts, (int, float)) and starts - self.clock_tolerance > now:
            raise TokenError("The token is not valid yet.")
        if self.audiences is not None:
            audience = claims.get("aud")
            meant_for = (audience if isinstance(audience, list) else [audience]) + [claims.get("azp")]
            if not any(wanted in meant_for for wanted in self.audiences):
                raise TokenError("The token was issued for a different audience.", 403)
        return claims

    def roles(self, claims: Dict[str, Any]) -> List[str]:
        return roles_of(claims, self.client_id, self.roles_claim)


def token_guard(issuer: str, **options: Any) -> Callable[..., Any]:
    """A ``guard`` for :func:`kagger.setup_kagger` (and the Flask and Django helpers).

    It lets a request through only when it carries a valid access token for
    ``issuer``, and answers 401 or 403 with a reason otherwise. The page that
    mounts Kagger is let through without one, so that visitors can sign in
    there: it is the document that is protected.

    What was verified is left where your ``spec`` function can read it:
    ``request.state.kagger`` (Starlette, FastAPI), ``flask.g.kagger`` or
    ``request.kagger`` (Django), as ``{"claims": ..., "roles": [...]}``.
    Other keyword arguments are those of :class:`TokenVerifier`.
    """
    verifier = TokenVerifier(issuer, **options)

    def refuse(request: Any, error: TokenError) -> Any:
        body = json.dumps({"error": str(error)})
        headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
        if error.status == 401:
            headers["WWW-Authenticate"] = 'Bearer error="invalid_token", error_description="%s"' % str(error).replace('"', "")
        if request is None:
            from flask import Response as FlaskResponse

            return FlaskResponse(body, status=error.status, mimetype="application/json", headers=headers)
        if hasattr(request, "scope"):
            from starlette.responses import Response as StarletteResponse

            return StarletteResponse(body, status_code=error.status, media_type="application/json", headers=headers)
        from django.http import HttpResponse

        return HttpResponse(body, status=error.status, content_type="application/json", headers=headers)

    def guard(request: Any = None) -> Any:
        if request is None:
            from flask import g, request as flask_request

            path, header = flask_request.path, flask_request.headers.get("Authorization")
        elif hasattr(request, "scope"):
            path, header = request.url.path, request.headers.get("authorization")
        else:
            path, header = request.path, request.headers.get("Authorization")
        # The page is only the shell that signs the visitor in; the document is what is guarded.
        if not path.rstrip("/").endswith("/openapi.json"):
            return None
        try:
            claims = verifier.verify(header)
        except TokenError as error:
            return refuse(request, error)
        verified = {"claims": claims, "roles": verifier.roles(claims)}
        if request is None:
            g.kagger = verified
        elif hasattr(request, "scope"):
            request.state.kagger = verified
        else:
            request.kagger = verified
        return None

    guard.verifier = verifier  # type: ignore[attr-defined]
    return guard
