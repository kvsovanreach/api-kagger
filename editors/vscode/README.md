# Kagger for VS Code

Preview an OpenAPI 3, Swagger 2.0 or AsyncAPI file as a [Kagger](https://github.com/kvsovanreach/api-kagger)
reference while you edit it, and see what makes the documentation worse underlined in the editor.

## What it does

- **Live preview.** Run **Kagger: Open Preview to the Side** (`Cmd/Ctrl+K P`, or the preview button
  in the editor's title bar). The panel follows the file as you type, follows the editor's light or
  dark theme, and pulls in files the spec references with `$ref`. While the file is half-typed and
  cannot be read, the last good version stays on screen.
- **A working console.** Requests go to the servers the spec lists. With `kagger.preview.mock` on
  (the default) the console can also answer from the spec's examples, so you can try an endpoint
  before the API exists.
- **Findings in the editor.** Missing summaries, undocumented responses, path parameters that do
  not match their path, unused schemas and so on appear in the Problems panel, each on the line it
  is about, with the rule id as its code.

## Rules

The extension uses the same rules as `kagger lint`. A `.kagger-lint.yaml`, `.yml` or `.json` in the
workspace folder changes severities, turns rules off and adds rules of your own; see
[Linting](https://github.com/kvsovanreach/api-kagger#linting) in the main README. To silence a rule
for one endpoint or schema, add `x-kagger-lint-ignore: [rule-id]` to it.

## Settings

| Setting                  | Default       | What it does                                              |
| ------------------------ | ------------- | --------------------------------------------------------- |
| `kagger.lint.enabled`    | `true`        | Underline findings in API description files.              |
| `kagger.lint.preset`     | `recommended` | `recommended`, `strict` or `minimal`, when no config file sets `extends`. |
| `kagger.lint.configFile` |               | A lint config to use instead of `.kagger-lint.*`.         |
| `kagger.preview.mock`    | `true`        | Let the console answer from the spec's examples.          |

## Building from a checkout

```sh
npm run build          # in the repository root
npm run build:vscode   # copies the bundle (kagger.js, kagger.css, kagger-khmer.css, core.mjs) into editors/vscode/media
npm run test:vscode    # runs the extension against a stand-in for the editor
```

Then open `editors/vscode` in VS Code and press F5, or package it with
`npx @vscode/vsce package` inside that folder.
