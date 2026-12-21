# Releasing

`api-kagger` is on npm and PyPI, published by hand (`npm publish --access public`; for Python,
`python -m build adapters/python` then `twine upload`).

`.github/workflows/release.yml` can do the same for every registry whose secret is set, but it is
**switched off**: it no longer runs when a tag is pushed, only when started by hand from the
Actions tab. The file says how to turn the tag trigger back on.

## One-time setup

| Registry | What to do | Repository secret |
| -------- | ---------- | ----------------- |
| npm (`api-kagger`) | Create an automation token on npmjs.com. | `NPM_TOKEN` |
| PyPI (`api-kagger`) | Create an API token on pypi.org. | `PYPI_TOKEN` |
| NuGet (`Kagger.AspNetCore`) | Create an API key on nuget.org. | `NUGET_API_KEY` |

The VS Code extension (`editors/vscode`) is not part of the workflow: package it with
`npx @vscode/vsce package` and publish it by hand once there is a Marketplace publisher.

Without any secret, the workflow still creates a GitHub release and tags the Go module. Attached to
the release, with a `SHA256SUMS` file:

- `kagger-<tag>.zip`: the whole bundle (scripts, stylesheets, `fonts/`, its own checksums);
- `kagger.js`, `kagger.css`, `kagger-khmer.css` and `kagger.linked.css` on their own;
- `api-kagger-<version>.tgz`, installable with `npm install <url>`;
- `api_kagger-<version>-py3-none-any.whl`, installable with `pip install <url>`.
- `kagger-sbom.cdx.json`, a CycloneDX list of everything the bundle is built from, build tools included.

Where the repository's plan includes attestations, the files also get a signed build provenance
statement (`gh attestation verify <file> --repo kvsovanreach/api-kagger`).

To make such a release: `npm run version:set <version>`, commit, push the tag, then start the
Release workflow by hand for that tag (it no longer starts on its own).

Not automated yet, because each needs more than a token:

- **Maven Central** (Spring starter): needs a verified namespace on central.sonatype.com and a GPG
  key to sign the artifacts. Until then, `mvn install` from `adapters/spring` works locally.
- **Packagist** (Laravel): Packagist reads a package from the root of a repository, so the adapter
  has to be mirrored to a repository of its own (a subtree split) and that repository submitted.
- **Go**: the module is fetched straight from GitHub, so it needs this repository to be public.
  The workflow creates the `adapters/go/vX.Y.Z` tag Go expects.

## Cutting a release

```sh
npm run version:set 0.2.0     # updates every package file
git commit -am "chore: release 0.2.0"
git tag v0.2.0
git push && git push --tags
```

The workflow refuses to run if the tag does not match `package.json`.
