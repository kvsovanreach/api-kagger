# Changelog

**On npm: 0.1.1, 0.2.0, and 0.2.4 onwards.** A heading marked "tag only" is a version that was
tagged in the repository but never published; its changes reached npm in the next published
version. Versions before 0.2.0 on npm are deprecated: see the 0.1.2 entry. On PyPI: 0.1.1, 0.2.0, and 0.2.4 onwards.

## 0.2.5

- **The sidebar no longer shows above the top bar when the page is pulled past its top.** The
  sidebar is fixed to the window and the top bar travels with the page, so the elastic scroll of
  a trackpad brought the bar down and left the sidebar above it. On screens wide enough to show
  the sidebar, the page no longer over-scrolls; on a phone, pulling down still works.

## 0.2.4

The first release on npm since 0.2.0. It carries everything from 0.2.1, 0.2.2 and 0.2.3 below.
Nothing in `mount()` or its options changed incompatibly: a page written for 0.2.0 works as it is.

- **`kagger copy-assets [dir]`** copies the browser files (`kagger.js`, `kagger.css`,
  `kagger-khmer.css`, `kagger.svg`) and the licence into a folder you serve; `--linked` copies
  `kagger.linked.css` and `fonts/` in place of the two stylesheets. Every file is checked against
  `SHA256SUMS` and nothing is written if one is missing or altered. (`kagger assets`, the name it
  had in 0.2.3, still works.)
- **A Vite plugin**, `api-kagger/vite`: `kaggerAssets()` serves those files from the package in
  development and copies them into the build.
- `api-kagger/SHA256SUMS` is exported.
- The phone audit now also runs at 390px and on a script-tag mount inside a host page, both
  filling the page and embedded in a box.

## 0.2.3 (tag only, not published)

- **Long generated names no longer make the page scroll sideways.** A schema named like
  `Body_create_jobs_batch_v1_jobs_batch_post` (as FastAPI writes them), or a long default or enum
  value, pushed the page wider than a phone screen (about 80px at 390px wide), in the standalone
  page and in a host page alike, in every version up to 0.2.2. Names, types and values now wrap.
- The package exports the built files by name: `api-kagger/kagger.js`,
  `api-kagger/kagger.linked.css`, `api-kagger/kagger.svg`, `api-kagger/fonts/*`,
  `api-kagger/dist/lib/*` (`api-kagger/kagger.css` and `api-kagger/kagger-khmer.css` were exported
  already).
- **Code samples for signed requests say they are not runnable.** Where the credentials are made
  per request (signed requests, DPoP, AWS Signature V4), the sample's headers are placeholders; it
  now opens with a comment saying so, in every language.
- Documentation: the three files and how `kagger-khmer.css` is found; a complete
  Content-Security-Policy, and what key-pair signing needs from it (nothing).
- The changelog ships in the package.

## 0.2.2 (tag only, not published)

- **Phones and tablets.** Below 1240px the secondary controls of the top bar (environment, saved
  requests, open spec, links, language, theme, sign-in) move into a "More" menu; before, the
  environment selector and the links were simply hidden. On a phone, dialogs open as sheets with
  their actions always in reach, search fills the screen with a Cancel button, console fields
  stack, tap targets are at least 32 to 44px, and form text is 16px so iOS does not zoom on focus.

## 0.2.1 (tag only, not published)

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

## 0.1.2 (tag only, not published)

**Not published to a registry: these fixes first reached npm in 0.2.0.** On npm, upgrade from
0.1.1 straight to 0.2.0 or later. (On PyPI the latest release is still 0.1.1 and does not have
them yet.) Advisory: [docs/advisories/2026-001-hidden-endpoints-and-token-audience.md](docs/advisories/2026-001-hidden-endpoints-and-token-audience.md).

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

## 0.1.0 (tag only, not published)

- First release.
