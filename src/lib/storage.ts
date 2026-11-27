import type { LiveResponse, TryValues } from './request';

/**
 * What Kagger remembers between visits, kept in localStorage per spec: the
 * values typed into each endpoint's console, and a short history of sent
 * requests. Files and credentials are never stored here.
 */

export type SavedValues = Pick<TryValues, 'params' | 'body' | 'contentType' | 'form'>;

export interface HistoryEntry {
  id: string;
  opId: string;
  method: string;
  path: string;
  url: string;
  /** When it was sent, as epoch milliseconds. */
  time: number;
  status: number;
  statusText: string;
  ms: number;
  size: number;
  contentType: string;
  /** Text bodies only, truncated; empty for images and other binary responses. */
  body: string;
  values: SavedValues;
}

const HISTORY_LIMIT = 30;
const BODY_LIMIT = 20_000;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable: remembering is best-effort */
  }
}

/** A short, stable key for a spec, so different APIs on one origin do not mix. */
export function specStorageKey(identity: string): string {
  let hash = 5381;
  for (let i = 0; i < identity.length; i++) hash = ((hash << 5) + hash + identity.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

const valuesKey = (spec: string, opId: string) => `kagger.values.${spec}.${opId}`;
const historyKey = (spec: string) => `kagger.history.${spec}`;

export const toSaved = (v: TryValues): SavedValues => ({ params: v.params, body: v.body, contentType: v.contentType, form: v.form });

export function loadValues(spec: string, opId: string): SavedValues | null {
  const saved = read<SavedValues>(valuesKey(spec, opId));
  return saved && typeof saved === 'object' && saved.params && typeof saved.params === 'object' ? saved : null;
}

export function saveValues(spec: string, opId: string, values: SavedValues | null): void {
  write(valuesKey(spec, opId), values);
}

export function loadHistory(spec: string): HistoryEntry[] {
  const list = read<HistoryEntry[]>(historyKey(spec));
  return Array.isArray(list) ? list.filter((e) => e && typeof e.opId === 'string' && e.values) : [];
}

export function saveHistory(spec: string, entries: HistoryEntry[]): void {
  write(historyKey(spec), entries.length ? entries : null);
}

export function addToHistory(entries: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  return [entry, ...entries].slice(0, HISTORY_LIMIT);
}

export function historyEntry(
  op: { id: string; method: string; path: string },
  url: string,
  values: TryValues,
  res: LiveResponse,
): HistoryEntry {
  return {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    opId: op.id,
    method: op.method,
    path: op.path,
    url,
    time: Date.now(),
    status: res.status,
    statusText: res.statusText,
    ms: res.ms,
    size: res.size,
    contentType: res.contentType,
    body: res.kind === 'text' ? res.body.slice(0, BODY_LIMIT) : '',
    values: toSaved(values),
  };
}

/** An environment the visitor added: a base URL with its own set of credentials. */
export interface CustomEnvironment {
  id: string;
  name: string;
  url: string;
}

export interface EnvironmentState {
  custom: CustomEnvironment[];
  /** Id of the environment in use; `null` means the spec's default server. */
  selected: string | null;
  /** Values chosen for server variables, by the server's default URL. */
  variables?: Record<string, Record<string, string>>;
}

export function loadEnvironments(spec: string): EnvironmentState {
  const saved = read<EnvironmentState>(`kagger.envs.${spec}`);
  const custom = Array.isArray(saved?.custom)
    ? saved.custom.filter((e) => e && typeof e.id === 'string' && typeof e.name === 'string' && typeof e.url === 'string')
    : [];
  const variables = saved?.variables && typeof saved.variables === 'object' ? saved.variables : {};
  return { custom, selected: typeof saved?.selected === 'string' ? saved.selected : null, variables };
}

export function saveEnvironments(spec: string, state: EnvironmentState): void {
  const hasVariables = Object.values(state.variables ?? {}).some((v) => Object.keys(v).length);
  write(`kagger.envs.${spec}`, state.custom.length || state.selected || hasVariables ? state : null);
}

/** Rebuilds the response panel's data from a history entry. */
export function responseFromHistory(entry: HistoryEntry): LiveResponse {
  return {
    status: entry.status,
    statusText: entry.statusText,
    ms: entry.ms,
    size: entry.size,
    contentType: entry.contentType,
    headers: [],
    kind: 'text',
    body: entry.body,
  };
}
