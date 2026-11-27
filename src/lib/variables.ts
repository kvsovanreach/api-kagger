import { useSyncExternalStore } from 'react';
import type { AuthValues, TryValues } from './request';

/**
 * Variables carry a value from one response into later requests: save a
 * reservation's `id` as `reservation_id`, then write `{{reservation_id}}` in
 * any console field (or credential) of another endpoint.
 *
 * They are kept per spec and environment in sessionStorage, so, like
 * credentials, they last for the tab only: captured values are often tokens.
 */

export type Variables = Record<string, string>;

const EMPTY: Variables = Object.freeze({}) as Variables;
const cache = new Map<string, Variables>();
const listeners = new Set<() => void>();
const key = (scope: string) => `kagger.vars.${scope}`;

function read(scope: string): Variables {
  if (!cache.has(scope)) {
    let value = EMPTY;
    try {
      const parsed = JSON.parse(sessionStorage.getItem(key(scope)) ?? 'null');
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length) value = parsed;
    } catch {
      /* unreadable: start empty */
    }
    cache.set(scope, value);
  }
  return cache.get(scope)!;
}

/** The current variables of a scope, outside React. */
export const readVariables = (scope: string): Variables => read(scope);

export function setVariables(scope: string, next: Variables): void {
  const cleaned = Object.fromEntries(Object.entries(next).filter(([name]) => name.trim()));
  cache.set(scope, Object.keys(cleaned).length ? cleaned : EMPTY);
  try {
    if (Object.keys(cleaned).length) sessionStorage.setItem(key(scope), JSON.stringify(cleaned));
    else sessionStorage.removeItem(key(scope));
  } catch {
    /* storage unavailable: kept in memory for this page */
  }
  listeners.forEach((notify) => notify());
}

export function setVariable(scope: string, name: string, value: string): void {
  setVariables(scope, { ...read(scope), [name]: value });
}

export function useVariables(scope: string): Variables {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => read(scope),
  );
}

const PLACEHOLDER = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;
export const isVariableName = (name: string) => /^[A-Za-z_][\w.-]*$/.test(name);

/** Replaces `{{name}}` with the variable's value. Unknown names are left as written. */
export function substitute(text: string, vars: Variables): string {
  if (!text.includes('{{')) return text;
  return text.replace(PLACEHOLDER, (match, name) => (name in vars ? vars[name] : match));
}

const mapValues = (record: Record<string, string>, vars: Variables) =>
  Object.fromEntries(Object.entries(record).map(([k, v]) => [k, substitute(v, vars)]));

/** Console inputs and credentials with every `{{variable}}` filled in. */
export function applyVariables(values: TryValues, auth: AuthValues, vars: Variables): { values: TryValues; auth: AuthValues } {
  if (vars === EMPTY || !Object.keys(vars).length) return { values, auth };
  return {
    values: { ...values, params: mapValues(values.params, vars), form: mapValues(values.form, vars), body: substitute(values.body, vars) },
    auth: mapValues(auth, vars),
  };
}

export interface Leaf {
  /** Path from the root, e.g. `data[0].id`. */
  path: string;
  value: string;
}

/** The scalar values in a JSON document with their paths, shallowest first. */
export function leafPaths(json: unknown, limit = 80): Leaf[] {
  const out: Leaf[] = [];
  const queue: [string, unknown][] = [['', json]];
  while (queue.length && out.length < limit) {
    const [path, node] = queue.shift()!;
    if (node !== null && typeof node === 'object') {
      const entries: [string, unknown][] = Array.isArray(node)
        ? node.slice(0, 5).map((v, i) => [`${path}[${i}]`, v])
        : Object.entries(node).map(([k, v]) => [/^[A-Za-z_$][\w$]*$/.test(k) ? (path ? `${path}.${k}` : k) : `${path}[${JSON.stringify(k)}]`, v]);
      queue.push(...entries);
    } else if (path && node !== null && node !== undefined) {
      out.push({ path, value: String(node) });
    }
  }
  return out;
}

/** Reads a value by a path produced by `leafPaths`. */
export function readPath(json: unknown, path: string): unknown {
  let current: unknown = json;
  for (const part of path.matchAll(/([A-Za-z_$][\w$]*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/g)) {
    if (current === null || typeof current !== 'object') return undefined;
    const keyName = part[1] ?? (part[2] !== undefined ? Number(part[2]) : JSON.parse(part[3]));
    current = (current as Record<string | number, unknown>)[keyName];
  }
  return current;
}

/** A rule that re-saves a variable from every new response of an endpoint. */
export interface CaptureRule {
  path: string;
  name: string;
}

export function loadCaptureRules(spec: string, opId: string): CaptureRule[] {
  try {
    const all = JSON.parse(localStorage.getItem(`kagger.captures.${spec}`) ?? '{}');
    return Array.isArray(all?.[opId]) ? all[opId].filter((r: CaptureRule) => r && typeof r.path === 'string' && typeof r.name === 'string') : [];
  } catch {
    return [];
  }
}

export function saveCaptureRules(spec: string, opId: string, rules: CaptureRule[]): void {
  try {
    const storageKey = `kagger.captures.${spec}`;
    const all = JSON.parse(localStorage.getItem(storageKey) ?? '{}') ?? {};
    if (rules.length) all[opId] = rules;
    else delete all[opId];
    if (Object.keys(all).length) localStorage.setItem(storageKey, JSON.stringify(all));
    else localStorage.removeItem(storageKey);
  } catch {
    /* storage unavailable */
  }
}
