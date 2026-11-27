import { exampleFromSchema } from './example';
import type { Operation, Param, SecurityScheme } from './openapi';

export interface TryValues {
  /** Keyed by `${in}:${name}`. */
  params: Record<string, string>;
  body: string;
  contentType: string | null;
}

/** Credential per security scheme key. Basic auth is stored as `user:password`. */
export type AuthValues = Record<string, string>;

export interface BuiltRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  form?: 'urlencoded' | 'multipart';
}

export interface LiveResponse {
  status: number;
  statusText: string;
  ms: number;
  size: number;
  contentType: string;
  headers: [string, string][];
  body: string;
}

export const paramKey = (p: Pick<Param, 'in' | 'name'>) => `${p.in}:${p.name}`;

const isJsonType = (ct: string) => /json/i.test(ct);
const formKind = (ct: string): BuiltRequest['form'] =>
  /x-www-form-urlencoded/i.test(ct) ? 'urlencoded' : /multipart\/form-data/i.test(ct) ? 'multipart' : undefined;

export function bodyExample(op: Operation, contentType: string | null): string {
  const media = op.requestBody?.content.find((m) => m.contentType === contentType);
  if (!media) return '';
  if (!isJsonType(media.contentType) && !formKind(media.contentType)) {
    return typeof media.example === 'string' ? media.example : '';
  }
  const value = media.example ?? exampleFromSchema(media.schema, 'request');
  return value === null || value === undefined ? '' : JSON.stringify(value, null, 2);
}

export function initialValues(op: Operation): TryValues {
  const params: Record<string, string> = {};
  for (const p of op.parameters) {
    const seed = p.example ?? p.schema?.example;
    params[paramKey(p)] = seed === undefined || seed === null ? '' : typeof seed === 'object' ? JSON.stringify(seed) : String(seed);
  }
  const contentType = op.requestBody?.content[0]?.contentType ?? null;
  return { params, contentType, body: bodyExample(op, contentType) };
}

export function missingRequired(op: Operation, values: TryValues): string[] {
  return op.parameters.filter((p) => p.required && !values.params[paramKey(p)]?.trim()).map((p) => p.name);
}

/**
 * Turns the form state into a concrete request. With `placeholders` on, gaps
 * are filled with readable stand-ins (`{id}`, `<token>`) for code samples;
 * with it off, only what the user actually provided is sent.
 */
export function buildRequest(
  op: Operation,
  serverUrl: string,
  values: TryValues,
  schemes: SecurityScheme[],
  auth: AuthValues,
  placeholders: boolean,
): BuiltRequest {
  const headers: Record<string, string> = {};
  const query: [string, string][] = [];

  let path = op.path;
  for (const p of op.parameters) {
    const value = values.params[paramKey(p)]?.trim() ?? '';
    if (p.in === 'path') {
      if (value) path = path.split(`{${p.name}}`).join(encodeURIComponent(value));
    } else if (p.in === 'query') {
      if (value) query.push([p.name, value]);
      else if (placeholders && p.required) query.push([p.name, `<${p.name}>`]);
    } else if (p.in === 'header') {
      if (value) headers[p.name] = value;
      else if (placeholders && p.required) headers[p.name] = `<${p.name}>`;
    }
  }

  // Prefer the first alternative the user has full credentials for.
  const requirement =
    op.security.find((keys) => keys.every((k) => auth[k]?.trim())) ?? (placeholders ? op.security[0] : undefined);
  for (const key of requirement ?? []) {
    const scheme = schemes.find((s) => s.key === key);
    const value = auth[key]?.trim() ?? '';
    if (!scheme) continue;
    if (scheme.type === 'apiKey' && scheme.name) {
      if (scheme.in === 'header') headers[scheme.name] = value || '<api-key>';
      else if (scheme.in === 'query') query.push([scheme.name, value || '<api-key>']);
    } else if (scheme.type === 'http' && scheme.scheme === 'basic') {
      headers.Authorization = `Basic ${value ? btoa(value) : '<credentials>'}`;
    } else {
      headers.Authorization = `Bearer ${value || '<token>'}`;
    }
  }

  const search = query
    .map(([k, v]) => `${encodeURIComponent(k)}=${/^<.*>$/.test(v) ? v : encodeURIComponent(v)}`)
    .join('&');
  const request: BuiltRequest = {
    method: op.method.toUpperCase(),
    url: `${serverUrl}${path}${search ? `?${search}` : ''}`,
    headers,
  };

  const canHaveBody = op.method !== 'get' && op.method !== 'head';
  if (canHaveBody && values.contentType && values.body.trim()) {
    request.headers['Content-Type'] = values.contentType;
    request.body = values.body;
    request.form = formKind(values.contentType);
  }
  return request;
}

export function formFields(body: string): [string, string][] | null {
  try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return Object.entries(parsed).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]);
  } catch {
    return null;
  }
}

export async function sendRequest(req: BuiltRequest): Promise<LiveResponse> {
  const headers = { ...req.headers };
  let body: BodyInit | undefined = req.body;

  if (req.body !== undefined && req.form) {
    const fields = formFields(req.body);
    if (!fields) throw new Error('For form content types, the body must be a JSON object of field names to values.');
    if (req.form === 'urlencoded') {
      body = new URLSearchParams(fields);
    } else {
      const data = new FormData();
      for (const [k, v] of fields) data.append(k, v);
      body = data;
      delete headers['Content-Type']; // the browser adds the multipart boundary
    }
  }

  const started = performance.now();
  let res: Response;
  try {
    res = await fetch(req.url, { method: req.method, headers, body });
  } catch {
    throw new Error(
      'The request never got a response. The server may be unreachable, or it may not allow cross-origin requests (CORS) from this page.',
    );
  }
  const text = await res.text();
  return {
    status: res.status,
    statusText: res.statusText,
    ms: Math.round(performance.now() - started),
    size: new Blob([text]).size,
    contentType: res.headers.get('content-type') ?? '',
    headers: [...res.headers.entries()],
    body: text,
  };
}
