# Hidden endpoints left in filtered documents; tokens for other applications accepted

| | |
| --- | --- |
| Package | `api-kagger` (npm); `api-kagger` (PyPI) |
| Affected | npm: `< 0.2.0` (published: 0.1.1). PyPI: `<= 0.1.1` |
| Patched | npm: `0.2.0`. PyPI: none yet |
| Severity | High (suggested CVSS 3.1: 7.5, `AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N`) |
| Weaknesses | CWE-200 (exposure of information), CWE-287 (improper authentication) |
| Status | Draft, not yet filed with GitHub |

## Summary

Two faults in the parts of Kagger that run on a server, both fixed in the source at 0.1.2 and first
published to npm in 0.2.0.

1. **The spec filter left some hidden endpoints in the document it served.** `x-internal` or
   `x-kagger-roles` written on a whole path, rather than on each operation, hid the operations in
   the page but did not remove them from the filtered OpenAPI document. Internal operations inside
   `callbacks` were kept as well. Anyone who could fetch the filtered document could read the
   paths, parameters and schemas that were meant to be withheld. Affected: `filterSpec` and the
   adapters' `audience` option (Node), `filter_spec` (Python), `FilterSpec` (Go), and
   `kagger filter` / `kagger build --roles`.
2. **`verify: true` accepted tokens issued for other applications.** With no audience configured,
   the Node token check (and Python's `token_guard`) accepted any valid token from the same
   identity provider, so a user of another application in the same realm could open docs that
   were meant for this one.

## Who is affected

- Applications that rely on the filter to keep endpoints from an audience, and mark them at path
  level or inside callbacks.
- Applications that put the docs behind `verify` (Node) or `token_guard` (Python) without an
  `audience`, on an identity provider shared with other applications.

Pages that only load `kagger.js` with a script tag and pass a spec of their own, with no filter
and no server-side token check, are not affected by either fault.

## What to do

- Upgrade to `api-kagger@0.2.0` or later on npm. The audience now defaults to `login.clientId`;
  `audience: null` restores the old behaviour.
- On PyPI no fixed release exists yet: pass `audience=` to `token_guard`, and mark hidden
  operations individually rather than on the path, until one is published.
- If you relied on the filter, treat documents served by 0.1.1 as having exposed the hidden
  endpoints: review what they described, and do not rely on those endpoints being unknown.

## Also fixed in the same release (lower severity)

- The standalone app took the sign-in provider from a link (`?login=<issuer>`), which allowed a
  crafted link to send visitors to another sign-in page under the site's name.
- The adapters did not forbid framing of the docs page (clickjacking of the console); Node, Python,
  Ruby and Go now send `frame-ancestors 'self'`.
- `kagger serve` and `kagger mock` answered requests addressed to any host name (DNS rebinding to a
  local spec); they now answer only as localhost.
