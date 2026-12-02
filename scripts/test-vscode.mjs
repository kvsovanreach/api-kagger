// Runs the VS Code extension against a stand-in for the editor: the real
// extension code, the real bundle, and a real browser for the preview page.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from './browser.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const tmp = mkdtempSync(join(tmpdir(), 'kagger-vscode-'));
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
};
const settle = (ms = 60) => new Promise((done) => setTimeout(done, ms));

// ── A small stand-in for the `vscode` module ──
const emitter = () => {
  const listeners = [];
  const event = (listener) => {
    listeners.push(listener);
    return { dispose() {} };
  };
  event.fire = (value) => listeners.forEach((listener) => listener(value));
  return event;
};
const fileUri = (fsPath) => ({ scheme: 'file', fsPath, path: fsPath, toString: () => pathToFileURL(fsPath).href });
const state = { settings: { 'lint.enabled': true, 'lint.preset': 'recommended', 'lint.configFile': '', 'preview.mock': true }, context: {}, warnings: [], infos: [], panels: [], commands: {}, diagnostics: new Map() };
const vscode = {
  Range: class {
    constructor(startLine, startCharacter, endLine, endCharacter) {
      this.start = { line: startLine, character: startCharacter };
      this.end = { line: endLine, character: endCharacter };
    }
  },
  Diagnostic: class {
    constructor(range, message, severity) {
      Object.assign(this, { range, message, severity });
    }
  },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  ViewColumn: { Beside: -2 },
  Uri: { joinPath: (base, ...parts) => fileUri(join(base.fsPath, ...parts)) },
  languages: {
    createDiagnosticCollection: () => ({ set: (uri, list) => state.diagnostics.set(uri.toString(), list), delete: (uri) => state.diagnostics.delete(uri.toString()), dispose() {} }),
  },
  commands: {
    registerCommand: (name, handler) => ((state.commands[name] = handler), { dispose() {} }),
    executeCommand: (name, key, value) => (name === 'setContext' ? (state.context[key] = value) : undefined),
  },
  workspace: {
    textDocuments: [],
    isTrusted: true,
    getConfiguration: () => ({ get: (key) => state.settings[key] }),
    getWorkspaceFolder: () => ({ uri: fileUri(tmp) }),
    onDidOpenTextDocument: emitter(),
    onDidChangeTextDocument: emitter(),
    onDidCloseTextDocument: emitter(),
    onDidSaveTextDocument: emitter(),
    onDidChangeConfiguration: emitter(),
  },
  window: {
    activeTextEditor: undefined,
    onDidChangeActiveTextEditor: emitter(),
    showWarningMessage: (text) => state.warnings.push(text),
    showInformationMessage: (text) => state.infos.push(text),
    createWebviewPanel: (type, title, show, options) => {
      const panel = {
        title,
        options,
        posted: [],
        disposed: false,
        receive: emitter(),
        webview: { cspSource: 'file:', html: '', asWebviewUri: (uri) => uri.toString(), postMessage: (message) => panel.posted.push(message), onDidReceiveMessage: (listener) => panel.receive(listener) },
        onDidDispose: () => ({ dispose() {} }),
        reveal: () => (panel.revealed = true),
        dispose: () => (panel.disposed = true),
      };
      state.panels.push(panel);
      return panel;
    },
  },
};
const Module = require('node:module');
const load = Module._load;
Module._load = (request, ...rest) => (request === 'vscode' ? vscode : load(request, ...rest));

const extension = require(join(root, 'editors/vscode/extension.js'));

// ── A workspace with a spec, a file it references, and a lint config ──
const SPEC = `openapi: 3.0.3
info:
  title: Orders API
  version: '2'
  description: Orders.
servers:
  - url: https://api.example
paths:
  /orders:
    get:
      operationId: list_orders
      summary: List orders
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema:
                $ref: './order.yaml#/Order'
  /orders/{id}:
    delete:
      summary: Cancel an order
      responses: {}
`;
writeFileSync(join(tmp, 'order.yaml'), 'Order:\n  type: object\n  properties:\n    id: { type: string, description: The id. }\n');
writeFileSync(join(tmp, '.kagger-lint.yaml'), 'rules:\n  operation-description: off\n  error-response: off\n  operation-tags: off\n  security-schemes: off\ncustom:\n  - id: id-camel\n    target: operation\n    field: operationId\n    casing: camel\n');
const document = (name, languageId, text) => {
  const doc = { uri: fileUri(join(tmp, name)), languageId, version: 1, text, getText: () => doc.text };
  return doc;
};
const spec = document('openapi.yaml', 'yaml', SPEC);
const notes = document('notes.yaml', 'yaml', 'title: shopping\nitems: [milk]\n');
vscode.workspace.textDocuments.push(spec, notes);
vscode.window.activeTextEditor = { document: spec };

check('only API descriptions are treated as specs', extension.isSpec(spec) && !extension.isSpec(notes) && extension.isSpec(document('a.json', 'json', '{\n  "swagger": "2.0"\n}')) && !extension.isSpec(document('a.md', 'markdown', 'openapi: 3')));

extension.activate({ extensionUri: fileUri(join(root, 'editors/vscode')), subscriptions: [] });
await settle(300);

const found = () => (state.diagnostics.get(spec.uri.toString()) ?? []).map((d) => `${d.range.start.line + 1}:${d.code}:${d.severity}`).sort();
check('findings are reported on the lines they are about', JSON.stringify(found()) === JSON.stringify(['10:id-camel:1', '21:operation-id:2', '21:path-params:0', '21:responses:0']), JSON.stringify(found()));
const first = state.diagnostics.get(spec.uri.toString()).find((d) => d.code === 'id-camel');
check('a finding underlines the key and names its source', first.range.start.character === 4 && first.range.end.character === 7 && first.source === 'kagger' && first.message.startsWith('GET /orders: '), JSON.stringify(first));
check('other files get no findings, and the editor is marked as showing a spec', !state.diagnostics.has(notes.uri.toString()) && state.context['kagger.isSpec'] === true);

// Typing fixes one finding; the diagnostics follow after a pause.
spec.text = SPEC.replace('list_orders', 'listOrders');
spec.version++;
vscode.workspace.onDidChangeTextDocument.fire({ document: spec });
await settle(700);
check('diagnostics follow the text as it changes', !found().some((f) => f.includes('id-camel')) && found().length === 3, JSON.stringify(found()));

// A config with a mistake is reported once and the default rules are used.
writeFileSync(join(tmp, '.kagger-lint.yaml'), 'rules:\n  nope: loud\n');
vscode.workspace.onDidSaveTextDocument.fire(notes);
await settle(300);
check('a broken lint config is explained and the defaults apply', state.warnings.length === 1 && state.warnings[0].includes('"nope", which is not a rule') && found().some((f) => f.includes('error-response')), state.warnings.join(' | '));
state.settings['lint.enabled'] = false;
vscode.workspace.onDidChangeConfiguration.fire({ affectsConfiguration: (section) => section === 'kagger' });
await settle(300);
check('turning linting off clears the findings', !state.diagnostics.has(spec.uri.toString()));
state.settings['lint.enabled'] = true;
rmSync(join(tmp, '.kagger-lint.yaml'));

// ── The preview panel, rendered in a real browser ──
state.commands['kagger.preview']();
const panel = state.panels[0];
check('the preview opens beside the editor with scripts limited to the bundle', panel?.title === 'Preview openapi.yaml' && panel.options.enableScripts && panel.options.localResourceRoots[0].fsPath.endsWith('media') && /script-src file: 'nonce-\w{32}'/.test(panel.webview.html) && panel.webview.html.includes("default-src 'none'"));
state.commands['kagger.preview']();
check('asking again reveals the same panel', state.panels.length === 1 && panel.revealed === true);

const pageFile = join(tmp, 'preview.html');
writeFileSync(pageFile, panel.webview.html.replace('<body>', '<body class="vscode-dark">'));
const browser = await launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (err) => errors.push(err.message));
page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
await page.addInitScript(() => {
  window.sent = [];
  window.acquireVsCodeApi = () => ({ postMessage: (message) => window.sent.push(message) });
});
await page.goto(pathToFileURL(pageFile).href);
await page.waitForFunction(() => window.sent.some((m) => m.type === 'ready'));
check('the page says when it is ready', panel.posted.length === 0);

panel.receive.fire({ type: 'ready' });
await settle(300);
const message = panel.posted.at(-1);
check('the spec is sent with its referenced files bundled', message?.type === 'spec' && message.mock === true && message.lint.extends === 'recommended' && !JSON.stringify(message.spec).includes('./order.yaml'), JSON.stringify(message)?.slice(0, 200));
await page.evaluate((m) => window.postMessage(m, '*'), message);
await page.waitForSelector('.intro h1');
const shown = await page.evaluate(() => ({ title: document.querySelector('.intro h1').textContent, ops: document.querySelectorAll('.op-title').length, dark: Boolean(document.querySelector('.kagger.theme-dark, .kagger[data-theme="dark"]')), lint: Boolean(document.querySelector('[data-testid="lint-open"]')) }));
check('the preview renders the spec, in the editor\'s theme, with its health report', shown.title === 'Orders API' && shown.ops === 2 && shown.dark && shown.lint, JSON.stringify(shown));

spec.text = spec.text.replace('Orders API', 'Orders API v2');
spec.version++;
vscode.workspace.onDidChangeTextDocument.fire({ document: spec });
await settle(700);
await page.evaluate((m) => window.postMessage(m, '*'), panel.posted.at(-1));
await page.waitForFunction(() => document.querySelector('.intro h1')?.textContent === 'Orders API v2');
check('the preview follows edits', true);

spec.text = 'openapi: 3.0.3\ninfo: [unclosed\n';
spec.version++;
vscode.workspace.onDidChangeTextDocument.fire({ document: spec });
await settle(700);
const problem = panel.posted.at(-1);
await page.evaluate((m) => window.postMessage(m, '*'), problem);
const banner = await page.evaluate(() => ({ shown: document.getElementById('problem').classList.contains('is-shown'), text: document.getElementById('problem').textContent, title: document.querySelector('.intro h1')?.textContent }));
check('a file that cannot be read keeps the last version on screen and says why', problem.type === 'problem' && banner.shown && banner.text.includes('not valid YAML yet') && banner.title === 'Orders API v2', JSON.stringify(banner));

await page.evaluate(() => (document.body.className = 'vscode-light'));
await page.waitForFunction(() => !document.querySelector('.kagger.theme-dark, .kagger[data-theme="dark"]'));
check('the preview follows a change of colour theme', true);
check('the page runs within its content security policy', errors.length === 0, errors.join(' | '));
await browser.close();

vscode.workspace.onDidCloseTextDocument.fire(spec);
check('closing the file closes its preview and clears its findings', panel.disposed && !state.diagnostics.has(spec.uri.toString()));

rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : '\nAll VS Code extension checks passed');
process.exit(failed ? 1 : 0);
