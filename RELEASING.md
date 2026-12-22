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

A tag says "this version exists". It is pushed only after the registry serves that version, so
that a tag never names something nobody can install.

```sh
npm run version:set 0.2.4          # updates every package file
# CHANGELOG.md: add the entry; correct the "On npm" line at the top
npm run build && npm test          # and the browser suites: smoke, smoke:embed, a11y, test:mobile, test:cli
git commit -am "chore: release 0.2.4" && git push

npm publish --access public
npm view api-kagger@0.2.4 version  # must print 0.2.4; if it does not, stop here

git tag v0.2.4 && git push origin v0.2.4
```

If a version is tagged and then not published after all, mark its changelog heading
`(tag only, not published)` and say in the next published entry that it carries those changes.
When telling anyone a version "is out", check `npm view api-kagger version` first.

The workflow refuses to run if the tag does not match `package.json`.

## A security release

After the fixed version is on the registry (the steps above), tell the people still on the old
ones. The changelog alone does not reach them; the registry and `npm audit` do.

1. **Deprecate the affected published versions**, naming the first fixed version that is actually
   on npm. Check which exist with `npm view api-kagger versions`; a range does not match
   prereleases, so name those separately.

   ```sh
   npm deprecate "api-kagger@<0.2.0" "Security: <what is wrong, in one sentence>. Fixed in 0.2.0; upgrade to 0.2.0 or later. See CHANGELOG.md."
   npm view api-kagger@0.1.1 deprecated    # prints the message when it took
   ```

2. **Publish an advisory**, so `npm audit` and Dependabot flag the versions. Write it in
   `docs/advisories/` first (what is affected, the range, the fixed version, what to do if you
   were exposed). Then, on GitHub: the repository's Security tab → Advisories → New draft, with
   ecosystem npm, package `api-kagger`, the affected range and the patched version; publish it
   when the text is right. Repository advisories need a public repository; while this one is
   private, send the same text through <https://github.com/advisories/new> or as a pull request
   to `github/advisory-database`.
3. Do the same on PyPI when the Python package is affected (yank the release on pypi.org with the
   reason; the advisory can list both ecosystems).
4. Add a line to `SECURITY.md` if the supported versions changed.
