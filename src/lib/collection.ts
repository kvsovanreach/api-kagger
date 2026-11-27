import type { Operation } from './openapi';
import { paramKey } from './request';
import type { Check } from './runner';
import type { HistoryEntry, SavedValues } from './storage';
import type { CaptureRule } from './variables';

/**
 * A collection is the visitor's own list of named requests for a spec. It can
 * be exported to a file and imported again, and requests can also be brought
 * in from a Postman collection (v2.x) or a cURL command.
 */

export interface SavedRequest {
  id: string;
  name: string;
  opId: string;
  values: SavedValues;
  createdAt: number;
  /** What a response must satisfy when the request is run; see lib/runner. */
  checks?: Check[];
  /** Values to save as variables from the response, for the requests that follow. */
  captures?: CaptureRule[];
}

const storageKey = (spec: string) => `kagger.collection.${spec}`;
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function loadCollection(spec: string): SavedRequest[] {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey(spec)) ?? '[]');
    return Array.isArray(list) ? list.filter((r) => r && typeof r.name === 'string' && typeof r.opId === 'string' && r.values) : [];
  } catch {
    return [];
  }
}

export function saveCollection(spec: string, requests: SavedRequest[]): void {
  try {
    if (requests.length) localStorage.setItem(storageKey(spec), JSON.stringify(requests));
    else localStorage.removeItem(storageKey(spec));
  } catch {
    /* storage unavailable */
  }
}

export const newRequest = (name: string, opId: string, values: SavedValues, extras: Pick<SavedRequest, 'checks' | 'captures'> = {}): SavedRequest => ({
  id: newId(),
  name,
  opId,
  values,
  createdAt: Date.now(),
  ...(extras.checks?.length ? { checks: extras.checks } : {}),
  ...(extras.captures?.length ? { captures: extras.captures } : {}),
});

/** A saved request in the shape the console restores from (status 0 = no response to show). */
export function asRestore(request: SavedRequest, op: Operation): HistoryEntry {
  return { id: request.id, opId: op.id, method: op.method, path: op.path, url: '', time: request.createdAt, status: 0, statusText: '', ms: 0, size: 0, contentType: '', body: '', values: request.values };
}

/* ───────── A request described independently of any spec ───────── */

export interface PortableRequest {
  name: string;
  method: string;
  /** Full URL or just a path; may contain `{{variables}}`. */
  url: string;
  headers: [string, string][];
  body?: string;
}

/** Headers the console sets itself, or that belong to credentials rather than to a saved request. */
const SKIPPED_HEADERS = new Set(['authorization', 'content-length', 'host', 'user-agent', 'accept-encoding', 'connection', 'cookie']);

function splitUrl(url: string): { path: string; query: [string, string][] } {
  // Drop the origin, or a leading {{baseUrl}}-style variable standing in for it.
  let rest = url.trim().replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '').replace(/^\{\{[^}]+\}\}(?=\/|\?|$)/, '');
  rest = rest.replace(/#.*$/, '');
  const at = rest.indexOf('?');
  const path = (at < 0 ? rest : rest.slice(0, at)) || '/';
  const query: [string, string][] = [];
  if (at >= 0) {
    for (const pair of rest.slice(at + 1).split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      const decode = (text: string) => {
        try {
          return decodeURIComponent(text.replace(/\+/g, ' '));
        } catch {
          return text;
        }
      };
      query.push([decode(eq < 0 ? pair : pair.slice(0, eq)), decode(eq < 0 ? '' : pair.slice(eq + 1))]);
    }
  }
  return { path: path.startsWith('/') ? path : `/${path}`, query };
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Finds the operation a request belongs to. The URL's path is matched against
 * each path template at its end, so any server prefix (`/v1`, `/api`) is
 * ignored; the most specific template wins.
 */
export function matchOperation(operations: Operation[], method: string, url: string): { op: Operation; pathValues: Record<string, string> } | null {
  const { path } = splitUrl(url);
  let best: { op: Operation; pathValues: Record<string, string>; score: number } | null = null;
  for (const op of operations) {
    if (op.kind !== 'operation' || op.method !== method.toLowerCase()) continue;
    const names: string[] = [];
    const pattern = op.path
      .split(/(\{[^}]+\})/)
      .map((part) => (part.startsWith('{') ? (names.push(part.slice(1, -1)), '([^/]+)') : escapeRegex(part)))
      .join('');
    const match = new RegExp(`${pattern.replace(/\/$/, '')}/?$`).exec(path);
    if (!match) continue;
    // Prefer more literal text and fewer parameters: /users/me beats /users/{id}.
    const score = op.path.replace(/\{[^}]+\}/g, '').length * 10 - names.length;
    if (!best || score > best.score) {
      const pathValues: Record<string, string> = {};
      names.forEach((name, i) => {
        try {
          pathValues[name] = decodeURIComponent(match[i + 1]);
        } catch {
          pathValues[name] = match[i + 1];
        }
      });
      best = { op, pathValues, score };
    }
  }
  return best && { op: best.op, pathValues: best.pathValues };
}

/** Maps a portable request onto an operation's console fields. */
export function toSavedValues(op: Operation, pathValues: Record<string, string>, request: PortableRequest): SavedValues {
  const { query } = splitUrl(request.url);
  const params: Record<string, string> = {};
  let contentType: string | null = null;
  for (const p of op.parameters) {
    if (p.in === 'path' && pathValues[p.name] !== undefined) params[paramKey(p)] = pathValues[p.name];
    if (p.in === 'query') {
      const hit = query.find(([name]) => name === p.name);
      if (hit) params[paramKey(p)] = hit[1];
    }
    if (p.in === 'header') {
      const hit = request.headers.find(([name]) => name.toLowerCase() === p.name.toLowerCase());
      if (hit) params[paramKey(p)] = hit[1];
    }
  }
  const declared = request.headers.find(([name]) => name.toLowerCase() === 'content-type')?.[1].split(';')[0].trim();
  const offered = op.requestBody?.content.map((m) => m.contentType) ?? [];
  if (request.body !== undefined && offered.length) {
    contentType = offered.find((type) => type === declared) ?? offered.find((type) => /json/.test(type) === /json/.test(declared ?? 'json')) ?? offered[0];
  }
  let body = request.body ?? '';
  if (body && /json/.test(contentType ?? '')) {
    try {
      body = JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      /* keep it as written, e.g. when it contains {{variables}} outside strings */
    }
  }
  return { params, body, contentType, form: {} };
}

export interface ImportResult {
  added: SavedRequest[];
  /** Requests with no matching endpoint in this spec, as "METHOD url". */
  skipped: string[];
}

export function importRequests(operations: Operation[], requests: PortableRequest[]): ImportResult {
  const added: SavedRequest[] = [];
  const skipped: string[] = [];
  for (const request of requests) {
    const match = matchOperation(operations, request.method, request.url);
    if (!match) {
      skipped.push(`${request.method.toUpperCase()} ${request.url}`);
      continue;
    }
    const headers = request.headers.filter(([name]) => !SKIPPED_HEADERS.has(name.toLowerCase()));
    added.push(newRequest(request.name, match.op.id, toSavedValues(match.op, match.pathValues, { ...request, headers })));
  }
  return { added, skipped };
}

/* ───────── Kagger's own export format ───────── */

export interface ExportFile {
  kagger: 1;
  api: string;
  exportedAt: string;
  requests: { name: string; method: string; path: string; values: SavedValues; checks?: Check[]; captures?: CaptureRule[] }[];
}

export function exportCollection(api: string, requests: SavedRequest[], operations: Operation[]): ExportFile {
  return {
    kagger: 1,
    api,
    exportedAt: new Date().toISOString(),
    requests: requests.flatMap((r) => {
      // Stored by method and path rather than by id, so the file survives a renamed operationId.
      const op = operations.find((o) => o.id === r.opId);
      return op ? [{ name: r.name, method: op.method, path: op.path, values: r.values, ...(r.checks ? { checks: r.checks } : {}), ...(r.captures ? { captures: r.captures } : {}) }] : [];
    }),
  };
}

function fromExport(file: ExportFile, operations: Operation[]): ImportResult {
  const added: SavedRequest[] = [];
  const skipped: string[] = [];
  for (const r of file.requests ?? []) {
    const op = operations.find((o) => o.kind === 'operation' && o.method === r.method && o.path === r.path);
    if (op && r.values && typeof r.values === 'object') added.push(newRequest(String(r.name ?? op.path), op.id, r.values, { checks: r.checks, captures: r.captures }));
    else skipped.push(`${String(r.method).toUpperCase()} ${r.path}`);
  }
  return { added, skipped };
}

/* ───────── Postman ───────── */

/* eslint-disable @typescript-eslint/no-explicit-any */
function postmanUrl(url: any): string {
  if (typeof url === 'string') return url;
  if (!url || typeof url !== 'object') return '';
  let raw: string = typeof url.raw === 'string' ? url.raw : `/${(url.path ?? []).join('/')}`;
  // Postman writes path variables as `:name`; use their saved value, or leave a variable to fill in.
  const values = new Map<string, string>((url.variable ?? []).map((v: any) => [String(v.key), String(v.value ?? '')]));
  raw = raw.replace(/(^|\/):([A-Za-z_][\w-]*)/g, (_m, slash, name) => `${slash}${values.get(name) || `{{${name}}}`}`);
  return raw;
}

function postmanBody(body: any): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  if (body.mode === 'raw' && typeof body.raw === 'string') return body.raw;
  if (body.mode === 'graphql' && body.graphql) return JSON.stringify(body.graphql);
  return undefined;
}

export function fromPostman(collection: any): PortableRequest[] {
  const out: PortableRequest[] = [];
  const walk = (items: any[], prefix: string) => {
    for (const item of items ?? []) {
      if (Array.isArray(item?.item)) walk(item.item, `${prefix}${item.name ?? 'Folder'} / `);
      else if (item?.request) {
        const request = typeof item.request === 'string' ? { method: 'GET', url: item.request } : item.request;
        out.push({
          name: `${prefix}${item.name ?? 'Request'}`,
          method: String(request.method ?? 'GET'),
          url: postmanUrl(request.url),
          headers: (request.header ?? []).filter((h: any) => h && !h.disabled).map((h: any) => [String(h.key), String(h.value ?? '')]),
          body: postmanBody(request.body),
        });
      }
    }
  };
  walk(collection?.item, '');
  return out;
}

/* ───────── cURL ───────── */

/** Splits a shell command into words, honouring quotes, backslashes and line continuations. */
function shellWords(command: string): string[] {
  const words: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let started = false;
  const text = command.replace(/\\\r?\n/g, ' ');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      else current += ch;
    } else if (quote === '"') {
      if (ch === '"') quote = null;
      else if (ch === '\\' && /["\\$`]/.test(text[i + 1] ?? '')) current += text[++i];
      else current += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      started = true;
    } else if (ch === '$' && text[i + 1] === "'") {
      // $'…' quoting, as produced by "Copy as cURL" in browsers.
      i++;
      let j = i + 1;
      for (; j < text.length && text[j] !== "'"; j++) {
        if (text[j] === '\\') {
          const next = text[++j];
          current += next === 'n' ? '\n' : next === 't' ? '\t' : next === 'r' ? '\r' : next;
        } else current += text[j];
      }
      i = j;
      started = true;
    } else if (ch === '\\' && i + 1 < text.length) {
      current += text[++i];
      started = true;
    } else if (/\s/.test(ch)) {
      if (started || current) words.push(current);
      current = '';
      started = false;
    } else {
      current += ch;
      started = true;
    }
  }
  if (started || current) words.push(current);
  return words;
}

const DATA_FLAGS = new Set(['-d', '--data', '--data-raw', '--data-binary', '--data-ascii', '--json']);
const VALUE_FLAGS = new Set(['-u', '--user', '-A', '--user-agent', '-e', '--referer', '-o', '--output', '-b', '--cookie', '-F', '--form', '--data-urlencode', '--connect-timeout', '-m', '--max-time', '--cacert', '--cert', '--key', '-x', '--proxy']);

/** Reads a `curl …` command. Returns null when the text is not one. */
export function parseCurl(command: string): PortableRequest | null {
  const words = shellWords(command.trim());
  if (words[0] !== 'curl') return null;
  let method: string | null = null;
  let url = '';
  const headers: [string, string][] = [];
  const data: string[] = [];
  let json = false;
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    if (word === '-X' || word === '--request') method = words[++i];
    else if (/^-X.+/.test(word)) method = word.slice(2);
    else if (word === '-H' || word === '--header') {
      const header = words[++i] ?? '';
      const at = header.indexOf(':');
      if (at > 0) headers.push([header.slice(0, at).trim(), header.slice(at + 1).trim()]);
    } else if (DATA_FLAGS.has(word)) {
      data.push(words[++i] ?? '');
      if (word === '--json') json = true;
    } else if (word === '--url') url = words[++i] ?? '';
    else if (word === '-G' || word === '--get') method = 'GET';
    else if (word === '-I' || word === '--head') method = 'HEAD';
    else if (VALUE_FLAGS.has(word)) i++;
    else if (!word.startsWith('-') && !url) url = word;
  }
  if (!url) return null;
  if (json && !headers.some(([name]) => name.toLowerCase() === 'content-type')) headers.push(['Content-Type', 'application/json']);
  const body = data.length ? data.join('&') : undefined;
  return { name: '', method: method ?? (body !== undefined ? 'POST' : 'GET'), url, headers, body };
}

/**
 * Imports from text: a Kagger export, a Postman collection, or one or more
 * cURL commands. Throws with a readable message when it is none of those.
 */
export function importFromText(text: string, operations: Operation[]): ImportResult {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('There is nothing to import.');
  if (trimmed.startsWith('{')) {
    let json: any;
    try {
      json = JSON.parse(trimmed);
    } catch {
      throw new Error('That looks like JSON, but it could not be parsed.');
    }
    if (json?.kagger === 1 && Array.isArray(json.requests)) return fromExport(json, operations);
    if (Array.isArray(json?.item)) return importRequests(operations, fromPostman(json));
    throw new Error('That JSON is neither a Kagger export nor a Postman collection (v2).');
  }
  // One or more cURL commands, each starting on its own line.
  const commands = trimmed.split(/\n(?=\s*curl\s)/).map(parseCurl);
  if (commands.some((c) => c === null)) throw new Error('Paste a cURL command, a Postman collection (v2) or a Kagger export.');
  const requests = (commands as PortableRequest[]).map((c) => {
    const match = matchOperation(operations, c.method, c.url);
    return { ...c, name: match ? `${match.op.summary ?? match.op.path} (imported)` : c.url };
  });
  return importRequests(operations, requests);
}
