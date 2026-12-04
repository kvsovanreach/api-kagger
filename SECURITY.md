# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use **Security → Report a vulnerability**
on the GitHub repository (a private security advisory). Say what is affected, how to reproduce it,
and what an attacker gains.

You can expect an acknowledgement within a week. Once a fix is ready it is released, and the
advisory is published with credit to you unless you would rather not be named.

## Supported versions

Kagger is at 0.x: only the latest release receives fixes.

## What counts

Kagger renders documents its operator may not have written, in a browser that may hold credentials.
Reports in these areas are especially welcome:

- script execution or HTML injection from a spec, a response, or an identity provider's answer;
- a credential or token reaching a server it was not entered for;
- a spec, or a file it references, reading local files or internal addresses during `kagger build`,
  `serve`, `lint` or in the VS Code extension;
- a token accepted by `verify` (Node) or `token_guard` (Python) that should have been refused;
- an operation or schema that `filterSpec`, `filter_spec`, `FilterSpec` or `kagger filter` should
  have removed but left in the output;
- an adapter serving a file it should not, or writing an option into the page unescaped.

Out of scope: the console sending a request the visitor asked it to send; a spec's author hiding
endpoints with the `roles` page option alone (the README says that is not protection); and denial
of service from a spec the operator chose to load.

## How the project protects itself

- The npm package has one runtime dependency (`yaml`); React is compiled into the bundle. `npm audit`
  runs in CI over all of it, build tools included, and must be clean.
- The security model is described in the README under "Security", with tests for each claim in
  `tests/security.test.ts`, `tests/auth.test.ts`, `tests/filter-spec.test.ts` and the adapter suites.
- Release files come with SHA-256 checksums, a CycloneDX SBOM, and (where the repository's plan
  allows) a build provenance attestation.
