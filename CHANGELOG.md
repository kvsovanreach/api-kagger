# Changelog

## 0.2.2

- **Phones and tablets.** Below 1240px the secondary controls of the top bar (environment, saved
  requests, open spec, links, language, theme, sign-in) move into a "More" menu; before, the
  environment selector and the links were simply hidden. On a phone, dialogs open as sheets with
  their actions always in reach, search fills the screen with a Cancel button, console fields
  stack, tap targets are at least 32 to 44px, and form text is 16px so iOS does not zoom on focus.

## 0.2.1

- The page shows which version of Kagger is running, at the foot of the sidebar. It is written in
  at build time from the package, so it is always the version that was installed. Also on the
  root element as `data-kagger-version`; `showVersion: false` hides it from the page.

## 0.2.0

- **Key-pair credentials.** The console and the command line can prove a request with a private
  key instead of a secret: by signing every request (HTTP Message Signatures, RFC 9421, with a
  `Content-Digest`), or with a key-bound token and a proof per request (`private_key_jwt` and
  DPoP). EC P-256, EC P-384, Ed25519 and RSA keys; the key is held in memory only.
  `kagger run` and `kagger verify` take `--key <scheme>=<file>`.
- Includes the security fixes of 0.1.2, which was not published to a registry.

## 0.1.2

Security fixes. Upgrade if you use the spec filter, `verify`, or the standalone app with sign-in.

- **The spec filter left some hidden endpoints in.** `x-internal` or `x-kagger-roles` written on a
  whole path (rather than on each operation) hid its operations in the page but did not remove them
  from the filtered document, and internal operations inside callbacks were kept as well. This
  affected `filterSpec` and the `audience` option (Node), `filter_spec` (Python), `FilterSpec`
  (Go) and `kagger filter`. If you rely on the filter to withhold endpoints, treat documents
  served by 0.1.0 and 0.1.1 as having exposed them.
- **`verify: true` accepted tokens issued for other applications.** With no audience given, any
  token from the same identity provider passed. The audience now defaults to `login.clientId`;
  `audience: null` restores the old behaviour. In Python, pass `audience=` to `token_guard`.
- **The standalone app let a link choose the sign-in provider** (`?login=<issuer>`), so a crafted
  link could send visitors to someone else's sign-in page under your site's name. A build now takes
  the provider only from its own settings (`VITE_KAGGER_LOGIN_*`).
- **Framing.** The Node, Python, Ruby and Go adapters send `frame-ancestors 'self'` with the page,
  so another site cannot frame the docs and steer clicks onto the console. `allowFraming` names
  other origins. An application's own Content-Security-Policy is never replaced.
- **`kagger serve` and `kagger mock`** answer only when addressed as localhost, which closes a
  DNS-rebinding route to a local spec. `--allow-host` adds a name.

## 0.1.1

- The package can be imported on a server (Next.js, Nuxt); 0.1.0 failed with "location is not defined".

## 0.1.0

- First release.
