import type { ApiModel, Operation } from './openapi';
import { buildRequest, initialValues, missingRequired, paramKey, sendRequest, type AuthValues, type BuiltRequest, type LiveResponse } from './request';
import { validateResponse } from './validate';

/**
 * Contract check: calls each endpoint of a running server with the examples
 * the spec gives, and compares what comes back with what the spec documents.
 * It finds drift (a field that changed type, a status nobody wrote down)
 * without anyone having to write tests. Used by `kagger verify`.
 */

export type Outcome = 'ok' | 'drift' | 'skipped' | 'error';

export interface VerifyResult {
  operationId?: string;
  method: string;
  path: string;
  /** The URL that was called; empty when the endpoint was skipped. */
  url: string;
  /** 0 when no response arrived. */
  status: number;
  ms: number;
  outcome: Outcome;
  /** One sentence: what matched, what drifted, or why it was skipped. */
  detail: string;
  /** Where the body departs from the schema, for `drift`. */
  issues: { path: string; message: string }[];
}

export interface VerifyReport {
  results: VerifyResult[];
  counts: Record<Outcome, number>;
}

export interface VerifyContext {
  model: ApiModel;
  serverUrl: string;
  auth: AuthValues;
  /** Parameter values by name, used where the spec gives no example (and over it where it does). */
  params?: Record<string, string>;
  /** Also call endpoints that change data (POST, PUT, PATCH, DELETE). Default false. */
  unsafe?: boolean;
  /** Treat a documented error response (4xx, 5xx) as drift: the example request should have worked. */
  strict?: boolean;
  /** Only these endpoints: operation ids, or "GET /path". */
  only?: string[];
  /** Give up on a request after this long. Default 15000 ms. */
  timeout?: number;
  send?: (request: BuiltRequest, signal: AbortSignal) => Promise<LiveResponse>;
  onResult?: (result: VerifyResult) => void;
  /** Stop at the first endpoint that drifted or could not be reached. */
  bail?: boolean;
}

const SAFE = ['get', 'head', 'options'];
const label = (op: Operation) => `${op.method.toUpperCase()} ${op.path}`;
const streams = (op: Operation) => op.responses.some((r) => r.content.some((m) => m.contentType === 'text/event-stream'));

export async function verifyServer(context: VerifyContext): Promise<VerifyReport> {
  const send = context.send ?? ((request, signal) => sendRequest(request, { signal }));
  const only = context.only?.map((entry) => entry.trim().toLowerCase()).filter(Boolean) ?? [];
  const results: VerifyResult[] = [];

  for (const op of context.model.operations) {
    if (op.kind !== 'operation') continue;
    if (only.length && !only.includes((op.operationId ?? '').toLowerCase()) && !only.includes(label(op).toLowerCase())) continue;
    const base = { operationId: op.operationId, method: op.method.toUpperCase(), path: op.path, url: '', status: 0, ms: 0, issues: [] };
    let result: VerifyResult;

    const values = initialValues(op);
    for (const p of op.parameters) {
      const given = context.params?.[p.name];
      if (given !== undefined) values.params[paramKey(p)] = given;
    }
    const missing = missingRequired(op, values);

    if (!SAFE.includes(op.method) && !context.unsafe) {
      result = { ...base, outcome: 'skipped', detail: 'It changes data. Pass --unsafe to call it.' };
    } else if (streams(op)) {
      result = { ...base, outcome: 'skipped', detail: 'It streams events, which cannot be compared with a schema.' };
    } else if (missing.length) {
      const parameter = missing.find((name) => op.parameters.some((p) => p.name === name));
      result = parameter
        ? { ...base, outcome: 'skipped', detail: `The spec has no example for ${missing.join(', ')}. Add one, or pass --param ${parameter}=…` }
        : { ...base, outcome: 'skipped', detail: `It needs ${missing.join(', ')}, which the spec gives no example for (file uploads are not sent).` };
    } else {
      const built = buildRequest(op, context.serverUrl, values, context.model.securitySchemes, context.auth, false);
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), context.timeout ?? 15000);
      try {
        const response = await send(built, abort.signal);
        const validation = validateResponse(op, response);
        const sent = { ...base, url: built.url, status: response.status, ms: response.ms };
        if (validation.result !== 'match' && validation.result !== 'unchecked') {
          result = { ...sent, outcome: 'drift', detail: validation.summary, issues: validation.issues.slice(0, 5).map((issue) => ({ path: issue.path || 'body', message: issue.message })) };
        } else if (context.strict && response.status >= 400) {
          result = { ...sent, outcome: 'drift', detail: `The example request was answered with ${response.status}. That status is documented, but the examples in the spec should describe a request that works.` };
        } else {
          result = { ...sent, outcome: 'ok', detail: validation.summary };
        }
      } catch (err) {
        const stopped = abort.signal.aborted;
        result = { ...base, url: built.url, outcome: 'error', detail: stopped ? `No response within ${context.timeout ?? 15000} ms.` : (err as Error).message.replace(/, or it may not allow cross-origin requests \(CORS\) from this page/, '') };
      } finally {
        clearTimeout(timer);
      }
    }
    results.push(result);
    context.onResult?.(result);
    if (context.bail && (result.outcome === 'drift' || result.outcome === 'error')) break;
  }

  const counts: Record<Outcome, number> = { ok: 0, drift: 0, skipped: 0, error: 0 };
  for (const result of results) counts[result.outcome]++;
  return { results, counts };
}
