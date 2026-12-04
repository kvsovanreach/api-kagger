'use strict';
/**
 * Checks the access token a visitor signed in with, on the server, so that
 * "protected docs" does not depend on what a browser chooses to show.
 *
 * A token is accepted when it is a JWT signed by the identity provider
 * (checked against the keys the provider publishes), issued by the expected
 * issuer, still valid, and, when asked, meant for the expected audience.
 * Nothing here needs a dependency: Node's own crypto does the work.
 */
const crypto = require('node:crypto');

const ALGORITHMS = {
  RS256: { hash: 'sha256' },
  RS384: { hash: 'sha384' },
  RS512: { hash: 'sha512' },
  PS256: { hash: 'sha256', pss: true },
  PS384: { hash: 'sha384', pss: true },
  PS512: { hash: 'sha512', pss: true },
  ES256: { hash: 'sha256', ec: true },
  ES384: { hash: 'sha384', ec: true },
  ES512: { hash: 'sha512', ec: true },
};
const KEY_TYPES = { RS: 'RSA', PS: 'RSA', ES: 'EC' };

/** Why a token was refused. `status` is the HTTP status to answer with. */
class TokenError extends Error {
  constructor(message, status = 401) {
    super(message);
    this.name = 'TokenError';
    this.status = status;
  }
}

const decode = (part) => {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    throw new TokenError('The token is not a well-formed JWT.');
  }
};

async function getJson(url, timeout) {
  let response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeout) });
  } catch (err) {
    throw new TokenError(`The identity provider could not be reached at ${url} (${err.cause?.message ?? err.message}).`, 503);
  }
  if (!response.ok) throw new TokenError(`The identity provider answered ${response.status} for ${url}.`, 503);
  return response.json();
}

/** Roles in the places providers put them: Keycloak's two, then `roles` and `groups`. */
function rolesOf(claims, { clientId, rolesClaim } = {}) {
  const dig = (path) => path.split('.').reduce((at, key) => (at && typeof at === 'object' ? at[key] : undefined), claims);
  const found = new Set();
  const add = (value) => {
    for (const role of Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\s,]+/) : []) if (typeof role === 'string' && role) found.add(role);
  };
  if (rolesClaim) for (const path of [rolesClaim].flat()) add(dig(path));
  else {
    add(claims.realm_access?.roles);
    if (clientId) add(claims.resource_access?.[clientId]?.roles);
    add(claims.roles);
    add(claims.groups);
  }
  return [...found];
}

/**
 * Makes a verifier for one identity provider.
 *
 *   const verify = createTokenVerifier({ issuer: 'https://id.example.com/realms/acme', audience: 'api-docs' });
 *   const { claims, roles } = await verify(req.headers.authorization);
 *
 * Options:
 *   issuer          The provider's issuer. Its discovery document names where the keys are.
 *   jwksUri         Where the keys are, when the provider has no discovery document.
 *   audience        Accept only tokens whose `aud` (or `azp`) is this, or one of these.
 *   clientId        Used to find client roles (`resource_access.<clientId>.roles`).
 *   rolesClaim      Dot path(s) to the roles, instead of the usual places.
 *   clockTolerance  Seconds of clock difference to allow. Default 30.
 *   algorithms      Signature algorithms to accept. Default: the RSA and EC ones; never `none` or HMAC.
 */
function createTokenVerifier(options = {}) {
  const issuer = String(options.issuer ?? '').replace(/\/+$/, '');
  if (!issuer) throw new Error('Kagger: token verification needs `issuer` (your identity provider\'s issuer URL).');
  const audiences = options.audience === undefined ? null : [options.audience].flat();
  const allowed = (options.algorithms ?? Object.keys(ALGORITHMS)).filter((name) => ALGORITHMS[name]);
  const tolerance = options.clockTolerance ?? 30;
  const timeout = options.timeout ?? 10_000;

  let keys = null;
  let loading = null;
  let lastLoad = 0;
  const loadKeys = () => {
    loading ??= (async () => {
      const uri = options.jwksUri ?? (await getJson(`${issuer}/.well-known/openid-configuration`, timeout)).jwks_uri;
      if (typeof uri !== 'string' || !/^https?:\/\//.test(uri)) throw new TokenError('The identity provider did not say where its keys are.', 503);
      const set = await getJson(uri, timeout);
      keys = Array.isArray(set.keys) ? set.keys : [];
      lastLoad = Date.now();
    })().finally(() => (loading = null));
    return loading;
  };
  const findKey = async (header) => {
    const match = () => (keys ?? []).find((key) => (header.kid === undefined || key.kid === header.kid) && key.kty === KEY_TYPES[header.alg.slice(0, 2)] && (key.use === undefined || key.use === 'sig'));
    if (!keys) await loadKeys();
    let key = match();
    // Providers rotate keys: look again for an unknown one, but not on every bad token.
    if (!key && Date.now() - lastLoad > 60_000) {
      await loadKeys();
      key = match();
    }
    return key;
  };

  return async function verify(token) {
    const raw = String(token ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!raw) throw new TokenError('No token was sent.');
    const parts = raw.split('.');
    if (parts.length !== 3) throw new TokenError('The token is not a well-formed JWT.');
    const header = decode(parts[0]);
    const claims = decode(parts[1]);
    const algorithm = ALGORITHMS[header.alg];
    if (!algorithm || !allowed.includes(header.alg)) throw new TokenError(`Tokens signed with "${header.alg}" are not accepted.`);

    const jwk = await findKey(header);
    if (!jwk) throw new TokenError('The token was signed with a key the identity provider does not list.');
    let valid = false;
    try {
      const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
      valid = crypto.verify(
        algorithm.hash,
        Buffer.from(`${parts[0]}.${parts[1]}`),
        algorithm.pss ? { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST } : algorithm.ec ? { key, dsaEncoding: 'ieee-p1363' } : key,
        Buffer.from(parts[2], 'base64url'),
      );
    } catch {
      valid = false;
    }
    if (!valid) throw new TokenError('The token\'s signature is not valid.');

    const now = Date.now() / 1000;
    if (String(claims.iss ?? '').replace(/\/+$/, '') !== issuer) throw new TokenError('The token comes from a different issuer.');
    if (typeof claims.exp !== 'number' || claims.exp + tolerance < now) throw new TokenError('The token has expired.');
    if (typeof claims.nbf === 'number' && claims.nbf - tolerance > now) throw new TokenError('The token is not valid yet.');
    if (audiences) {
      const meantFor = [claims.aud, claims.azp].flat().filter((value) => typeof value === 'string');
      if (!audiences.some((audience) => meantFor.includes(audience))) throw new TokenError('The token was issued for a different audience.', 403);
    }
    return { claims, roles: rolesOf(claims, options) };
  };
}

module.exports = { createTokenVerifier, TokenError, rolesOf };
