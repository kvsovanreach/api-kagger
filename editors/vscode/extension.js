// The Kagger extension: a live preview of the OpenAPI file being edited, and
// its documentation-quality findings as editor diagnostics. Everything it
// needs is in ./media, copied there by `npm run build:vscode`.
const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');

const LANGUAGES = ['yaml', 'json', 'jsonc'];
const CONFIG_NAMES = ['.kagger-lint.yaml', '.kagger-lint.yml', '.kagger-lint.json'];
const SEVERITY = { error: 'Error', warning: 'Warning', info: 'Information' };

let corePromise;
/** The browser-free core (parsing, linting, positions). It is an ES module, so it is imported lazily. */
const loadCore = () => (corePromise ??= import(pathToFileURL(path.join(__dirname, 'media', 'core.mjs')).href));

/** True for a YAML or JSON file whose first lines declare an API description. */
function isSpec(document) {
  if (!document || !LANGUAGES.includes(document.languageId)) return false;
  const head = document.getText().slice(0, 4000);
  return /^\s*[{]?\s*["']?(openapi|swagger|asyncapi)["']?\s*:/m.test(head);
}

/** Reads a file a spec references. In a workspace that is not trusted, nothing is fetched from the network. */
const readText = async (url) => {
  if (url.startsWith('file:')) return fs.readFile(fileURLToPath(url), 'utf8');
  if (!vscode.workspace.isTrusted) throw new Error('remote references are not followed in an untrusted workspace');
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.text();
};

/**
 * Parses the document and pulls in the files it references.
 * @returns {Promise<{ spec?: object, error?: string }>}
 */
async function readSpec(document) {
  const core = await loadCore();
  let spec;
  try {
    spec = core.parseText(document.getText());
  } catch (err) {
    return { error: `This file is not valid ${document.languageId === 'yaml' ? 'YAML' : 'JSON'} yet: ${err.message.split('\n')[0]}` };
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return { error: 'This file is not an API description.' };
  // Relative references only mean something for a file that has a place on disk.
  if (document.uri.scheme === 'file' && spec.openapi) {
    await core.bundleExternalRefs(spec, pathToFileURL(document.uri.fsPath).href, { fetchText: readText, parse: core.parseText });
  }
  return { spec };
}

/** The lint config for a document: the workspace's file, with the preset from the settings underneath. */
async function lintConfig(document, warn) {
  const core = await loadCore();
  const settings = vscode.workspace.getConfiguration('kagger', document.uri);
  const folder = vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath ?? (document.uri.scheme === 'file' ? path.dirname(document.uri.fsPath) : null);
  const chosen = settings.get('lint.configFile');
  let config = {};
  if (folder) {
    for (const name of chosen ? [chosen] : CONFIG_NAMES) {
      const file = path.resolve(folder, name);
      let text;
      try {
        text = await fs.readFile(file, 'utf8');
      } catch {
        if (chosen) warn(`Kagger: could not read the lint config "${chosen}".`);
        continue;
      }
      try {
        const parsed = core.parseText(text) ?? {};
        const problems = core.checkLintConfig(parsed);
        if (problems.length) warn(`Kagger: ${path.basename(file)} has problems, so the default rules are used. ${problems[0]}`);
        else config = parsed;
      } catch (err) {
        warn(`Kagger: ${path.basename(file)} is not valid JSON or YAML. ${err.message.split('\n')[0]}`);
      }
      break;
    }
  }
  return config.extends ? config : { ...config, extends: settings.get('lint.preset') ?? 'recommended' };
}

/** The findings for a document, as editor diagnostics. */
async function diagnosticsFor(document, warn) {
  const core = await loadCore();
  const { spec } = await readSpec(document);
  if (!spec) return []; // The YAML and JSON extensions already report syntax errors.
  let report;
  try {
    // parseSpec also converts Swagger 2.0 and AsyncAPI, so every format is checked the same way.
    report = core.lintSpec(core.parseSpec(JSON.stringify(spec)), undefined, await lintConfig(document, warn));
  } catch (err) {
    const diagnostic = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 1), err.message, vscode.DiagnosticSeverity.Error);
    diagnostic.source = 'kagger';
    return [diagnostic];
  }
  // The text is parsed once for every finding, not once per finding.
  const locate = core.createLocator(document.getText());
  return report.issues.map((issue) => {
    const at = locate?.(issue.pointer) ?? { line: 1, column: 1, endColumn: 2 };
    const range = new vscode.Range(at.line - 1, at.column - 1, at.line - 1, at.endColumn - 1);
    const diagnostic = new vscode.Diagnostic(range, `${issue.where}: ${issue.message}`, vscode.DiagnosticSeverity[SEVERITY[issue.severity]]);
    diagnostic.source = 'kagger';
    diagnostic.code = issue.rule;
    return diagnostic;
  });
}

function nonce() {
  return Array.from({ length: 32 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 62)]).join('');
}

/** The page inside the preview panel. It waits for the spec to arrive as a message. */
function previewHtml(webview, mediaUri) {
  const script = webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'kagger.js'));
  const style = webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'kagger.css'));
  const id = nonce();
  // The console sends requests wherever the spec's servers are, so connections are open; scripts are not.
  const policy = [
    "default-src 'none'",
    `script-src ${webview.cspSource} 'nonce-${id}'`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `font-src ${webview.cspSource} data:`,
    `img-src ${webview.cspSource} https: http: data: blob:`,
    'connect-src https: http:',
  ].join('; ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kagger preview</title>
<link rel="stylesheet" href="${style}">
<style>
  html, body { margin: 0; padding: 0; height: 100%; }
  #problem { display: none; position: sticky; top: 0; z-index: 100; margin: 0; padding: 8px 14px; font: 13px/1.4 system-ui, sans-serif; background: #7a1f1f; color: #fff; }
  #problem.is-shown { display: block; }
</style>
</head>
<body>
<p id="problem" role="status"></p>
<div id="root"></div>
<script nonce="${id}" src="${script}"></script>
<script nonce="${id}">
  const host = acquireVsCodeApi();
  const problem = document.getElementById('problem');
  let instance = null;
  let theme = document.body.classList.contains('vscode-light') ? 'light' : 'dark';
  let last = null;
  const render = () => {
    if (!last) return;
    const options = { spec: last.spec, theme, persist: false, lint: last.lint, mock: last.mock, allowOpenSpec: false };
    if (instance) instance.update(options);
    else instance = Kagger.mount('#root', options);
  };
  window.addEventListener('message', (event) => {
    const message = event.data;
    if (message.type === 'spec') {
      last = message;
      problem.classList.remove('is-shown');
      render();
    } else if (message.type === 'problem') {
      problem.textContent = message.text + ' Showing the last version that could be read.';
      problem.classList.add('is-shown');
    }
  });
  // Follow the editor's colour theme, which VS Code reflects in the body class.
  new MutationObserver(() => {
    const next = document.body.classList.contains('vscode-light') ? 'light' : 'dark';
    if (next !== theme) {
      theme = next;
      render();
    }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  host.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
}

function activate(context) {
  const mediaUri = vscode.Uri.joinPath(context.extensionUri, 'media');
  const diagnostics = vscode.languages.createDiagnosticCollection('kagger');
  /** Open previews, by document URI. */
  const previews = new Map();
  const timers = new Map();
  const warned = new Set();
  const warn = (text) => {
    if (warned.has(text)) return;
    warned.add(text);
    vscode.window.showWarningMessage(text);
  };

  const lint = async (document) => {
    const enabled = vscode.workspace.getConfiguration('kagger', document.uri).get('lint.enabled');
    if (!enabled || !isSpec(document)) return diagnostics.delete(document.uri);
    const version = document.version;
    const found = await diagnosticsFor(document, warn);
    // Typing may have moved on while the references were being read.
    if (document.version === version) diagnostics.set(document.uri, found);
  };

  const sendSpec = async (document) => {
    const preview = previews.get(document.uri.toString());
    if (!preview?.ready) return;
    const { spec, error } = await readSpec(document);
    if (error) return preview.panel.webview.postMessage({ type: 'problem', text: error });
    const settings = vscode.workspace.getConfiguration('kagger', document.uri);
    preview.panel.webview.postMessage({
      type: 'spec',
      spec,
      lint: settings.get('lint.enabled') ? await lintConfig(document, warn) : false,
      mock: settings.get('preview.mock') !== false,
    });
  };

  const refresh = (document, delay) => {
    const key = document.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        lint(document).catch((err) => console.error('kagger lint', err));
        sendSpec(document).catch((err) => console.error('kagger preview', err));
      }, delay),
    );
  };

  const markEditor = (editor) => vscode.commands.executeCommand('setContext', 'kagger.isSpec', isSpec(editor?.document));

  const openPreview = (uri) => {
    const document = uri ? vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString()) : vscode.window.activeTextEditor?.document;
    if (!document) return vscode.window.showInformationMessage('Open an OpenAPI file first.');
    const key = document.uri.toString();
    const existing = previews.get(key);
    if (existing) return existing.panel.reveal(vscode.ViewColumn.Beside, true);

    const panel = vscode.window.createWebviewPanel('kagger.preview', `Preview ${path.basename(document.uri.path)}`, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [mediaUri],
    });
    const preview = { panel, ready: false };
    previews.set(key, preview);
    panel.webview.onDidReceiveMessage((message) => {
      if (message?.type !== 'ready') return;
      preview.ready = true;
      sendSpec(document).catch((err) => console.error('kagger preview', err));
    });
    panel.onDidDispose(() => previews.delete(key));
    panel.webview.html = previewHtml(panel.webview, mediaUri);
    return panel;
  };

  context.subscriptions.push(
    diagnostics,
    vscode.commands.registerCommand('kagger.preview', openPreview),
    vscode.commands.registerCommand('kagger.lint', async () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document) return;
      if (!isSpec(document)) return vscode.window.showInformationMessage('This file does not look like an OpenAPI, Swagger or AsyncAPI document.');
      const found = await diagnosticsFor(document, warn);
      diagnostics.set(document.uri, found);
      if (found.length) vscode.commands.executeCommand('workbench.actions.view.problems');
      else vscode.window.showInformationMessage('Kagger found no problems in this spec.');
    }),
    vscode.workspace.onDidOpenTextDocument((document) => refresh(document, 0)),
    vscode.workspace.onDidChangeTextDocument((event) => {
      refresh(event.document, 350);
      if (event.document === vscode.window.activeTextEditor?.document) markEditor(vscode.window.activeTextEditor);
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      diagnostics.delete(document.uri);
      previews.get(document.uri.toString())?.panel.dispose();
    }),
    vscode.workspace.onDidSaveTextDocument((saved) => {
      // A saved lint config, or a file another spec references, changes what the open specs say.
      warned.clear();
      for (const document of vscode.workspace.textDocuments) if (document !== saved && isSpec(document)) refresh(document, 0);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration('kagger')) return;
      for (const document of vscode.workspace.textDocuments) refresh(document, 0);
    }),
    vscode.window.onDidChangeActiveTextEditor(markEditor),
  );

  markEditor(vscode.window.activeTextEditor);
  for (const document of vscode.workspace.textDocuments) refresh(document, 0);
}

function deactivate() {}

module.exports = { activate, deactivate, isSpec, previewHtml };
