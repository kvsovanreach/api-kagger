import { matchOperation } from './collection';
import { exampleFromSchema } from './example';
import type { ApiModel, Operation, ResponseDef } from './openapi';

/**
 * Answers a request the way the spec says the API would: the documented
 * example for the matching endpoint, or one generated from its schema. Used
 * by `kagger mock`, so a front end (or the docs console) can be built against
 * an API that does not exist yet.
 */

export interface MockRequest {
  method: string;
  /** Path with optional query string, e.g. `/v1/pets?limit=2`. */
  url: string;
  /** Header names in lower case. */
  headers: Record<string, string | undefined>;
}

export interface MockResponse {
  status: number;
  headers: Record<string, string>;
  /** Text body; empty when the response has none. */
  body: string;
  /** The operation that answered, when one matched. */
  operation?: Operation;
}

const problem = (status: number, code: string, message: string): MockResponse => ({
  status,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ error: { code, message } }, null, 2),
});

/** `code=404, example=empty` → { code: '404', example: 'empty' } (RFC 7240 style). */
function preferences(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(/[,;]/)) {
    const [key, value] = part.split('=').map((s) => s.trim());
    if (key && value) out[key.toLowerCase()] = value.replace(/^"|"$/g, '');
  }
  return out;
}

const numeric = (status: string, fallback: number) => (/^\d{3}$/.test(status) ? Number(status) : /^\dXX$/i.test(status) ? Number(status[0]) * 100 : fallback);

function pick(op: Operation, wanted: string | undefined): ResponseDef | undefined {
  if (wanted) {
    return op.responses.find((r) => r.status === wanted) ?? op.responses.find((r) => r.status.toUpperCase() === `${wanted[0]}XX`);
  }
  return op.responses.find((r) => /^2/.test(r.status)) ?? op.responses.find((r) => r.status === 'default') ?? op.responses[0];
}

function render(op: Operation, response: ResponseDef, fallbackStatus: number, exampleName?: string): MockResponse {
  const status = numeric(response.status, fallbackStatus);
  const media = response.content.find((m) => /json/i.test(m.contentType)) ?? response.content[0];
  if (!media || status === 204 || status === 304) return { status, headers: {}, body: '', operation: op };
  const named = exampleName ? media.examples.find((e) => e.name === exampleName) : undefined;
  const value = named ? named.value : (media.example ?? exampleFromSchema(media.schema, 'response'));
  const body = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return { status, headers: { 'Content-Type': media.contentType }, body, operation: op };
}

/** The credentials an operation asks for are present (their values are not checked). */
function hasCredentials(model: ApiModel, op: Operation, request: MockRequest, query: URLSearchParams): boolean {
  if (!op.security.length) return true;
  return op.security.some((requirement) =>
    requirement.every((key) => {
      const scheme = model.securitySchemes.find((s) => s.key === key);
      if (!scheme) return true;
      if (scheme.type === 'apiKey' && scheme.name) {
        return scheme.in === 'query' ? query.has(scheme.name) : scheme.in === 'header' ? Boolean(request.headers[scheme.name.toLowerCase()]) : true;
      }
      return Boolean(request.headers.authorization);
    }),
  );
}

export function mockResponse(model: ApiModel, request: MockRequest): MockResponse {
  const operations = model.operations.filter((o) => o.kind === 'operation');
  const match = matchOperation(operations, request.method, request.url);
  if (!match) {
    // The path may exist under another method.
    const others = [...new Set(operations.map((o) => o.method))].filter((m) => matchOperation(operations, m, request.url));
    if (others.length) {
      return { ...problem(405, 'method_not_allowed', `This path does not accept ${request.method.toUpperCase()}.`), headers: { 'Content-Type': 'application/json', Allow: others.map((m) => m.toUpperCase()).join(', ') } };
    }
    return problem(404, 'not_found', `No endpoint in the spec matches ${request.method.toUpperCase()} ${request.url.split('?')[0]}.`);
  }
  const { op } = match;
  const query = new URLSearchParams(request.url.split('?')[1] ?? '');
  const prefer = preferences(request.headers.prefer);

  // An explicitly requested status wins over the checks below.
  if (prefer.code) {
    const chosen = pick(op, prefer.code);
    if (!chosen) return problem(400, 'unknown_status', `${op.method.toUpperCase()} ${op.path} documents no ${prefer.code} response (it has: ${op.responses.map((r) => r.status).join(', ')}).`);
    return render(op, chosen, Number(prefer.code), prefer.example);
  }

  if (!hasCredentials(model, op, request, query)) {
    const documented = op.responses.find((r) => r.status === '401');
    return documented ? render(op, documented, 401) : { ...problem(401, 'unauthorized', 'This endpoint needs credentials. Any value is accepted by the mock.'), operation: op };
  }
  const missing = op.parameters.filter((p) => p.required && ((p.in === 'query' && !query.has(p.name)) || (p.in === 'header' && !request.headers[p.name.toLowerCase()])));
  if (missing.length) {
    const documented = op.responses.find((r) => r.status === '400' || r.status === '422');
    if (documented) return render(op, documented, 400);
    return { ...problem(400, 'missing_parameter', `Missing required ${missing.map((p) => `${p.in} parameter "${p.name}"`).join(' and ')}.`), operation: op };
  }

  const chosen = pick(op, undefined);
  if (!chosen) return { status: 200, headers: {}, body: '', operation: op };
  return render(op, chosen, 200, prefer.example);
}
