import type { SavedRequest } from './collection';
import type { ApiModel, Operation } from './openapi';
import { buildRequest, initialValues, sendRequest, type AuthValues, type BuiltRequest, type LiveResponse, type TryValues } from './request';
import { validateResponse } from './validate';
import { applyVariables, readPath, type Variables } from './variables';

/**
 * Runs saved requests one after another, the way a person would click through
 * them: each response can feed variables to the next request, and each
 * request's checks decide whether it passed. Used by "Run all" in the page
 * and by `kagger run` on the command line.
 */

/** Something a response must satisfy for its request to pass. */
export type Check =
  | { type: 'status'; equals: number }
  | { type: 'spec' }
  | { type: 'path'; path: string; is: 'present' | 'equal'; value?: string }
  | { type: 'time'; below: number };

export interface CheckResult {
  label: string;
  ok: boolean;
  /** Why it failed, when it did. */
  detail?: string;
}

export interface StepResult {
  name: string;
  method: string;
  url: string;
  /** 0 when no response arrived. */
  status: number;
  ms: number;
  checks: CheckResult[];
  /** Set when the request could not be sent or has no endpoint in this spec. */
  error?: string;
  ok: boolean;
}

export interface RunReport {
  steps: StepResult[];
  passed: number;
  failed: number;
}

export interface RunContext {
  model: ApiModel;
  serverUrl: string;
  auth: AuthValues;
  /** Starting variables; captures made during the run are added to a copy. */
  variables: Variables;
  /** How to send a request. Defaults to the network. */
  send?: (request: BuiltRequest) => Promise<LiveResponse>;
  /** Called after each step, for progress display. */
  onStep?: (step: StepResult, index: number) => void;
  /** Stop at the first failing step. */
  bail?: boolean;
}

/** The checks a saved request gets when none were chosen: a success status that fits the spec. */
export const DEFAULT_CHECKS: Check[] = [{ type: 'spec' }];

/** Checks worth keeping from a response that looked right: its status, and that it fits the spec. */
export function checksFrom(response: LiveResponse): Check[] {
  return [{ type: 'status', equals: response.status }, { type: 'spec' }];
}

function evaluate(check: Check, op: Operation, response: LiveResponse): CheckResult {
  if (check.type === 'status') {
    return { label: `status is ${check.equals}`, ok: response.status === check.equals, detail: `got ${response.status}` };
  }
  if (check.type === 'time') {
    return { label: `answers within ${check.below} ms`, ok: response.ms <= check.below, detail: `took ${response.ms} ms` };
  }
  if (check.type === 'spec') {
    const validation = validateResponse(op, response);
    const ok = validation.result === 'match' || validation.result === 'unchecked';
    const first = validation.issues[0];
    return { label: 'matches the spec', ok, detail: first ? `${validation.summary} ${first.path || 'body'} ${first.message}` : validation.summary };
  }
  let value: unknown;
  try {
    value = readPath(JSON.parse(response.body), check.path);
  } catch {
    return { label: `${check.path} ${check.is === 'present' ? 'is present' : `is ${check.value}`}`, ok: false, detail: 'the response is not JSON' };
  }
  if (check.is === 'present') return { label: `${check.path} is present`, ok: value !== undefined && value !== null, detail: 'it is missing' };
  return { label: `${check.path} is ${check.value}`, ok: String(value) === check.value, detail: `got ${value === undefined ? 'nothing' : JSON.stringify(value)}` };
}

/** Saved inputs over the spec's defaults, without anything browser-specific. */
function valuesFor(op: Operation, request: SavedRequest): TryValues {
  const fresh = initialValues(op);
  return {
    ...fresh,
    params: { ...fresh.params, ...request.values.params },
    form: { ...fresh.form, ...request.values.form },
    contentType: request.values.contentType ?? fresh.contentType,
    body: request.values.body || (request.values.contentType === fresh.contentType ? fresh.body : ''),
  };
}

export async function runCollection(requests: SavedRequest[], context: RunContext): Promise<RunReport> {
  const variables: Variables = { ...context.variables };
  const send = context.send ?? sendRequest;
  const steps: StepResult[] = [];

  for (const [index, saved] of requests.entries()) {
    const op = context.model.operations.find((o) => o.id === saved.opId);
    let step: StepResult;
    if (!op) {
      step = { name: saved.name, method: '', url: '', status: 0, ms: 0, checks: [], error: 'This spec has no endpoint for this request.', ok: false };
    } else {
      const filled = applyVariables(valuesFor(op, saved), context.auth, variables);
      const built = buildRequest(op, context.serverUrl, filled.values, context.model.securitySchemes, filled.auth, false);
      try {
        const response = await send(built);
        const checks = (saved.checks?.length ? saved.checks : DEFAULT_CHECKS).map((check) => evaluate(check, op, response));
        // Feed the next requests: `{{name}}` in a later step sees what this one returned.
        for (const rule of saved.captures ?? []) {
          try {
            const value = readPath(JSON.parse(response.body), rule.path);
            if (value !== undefined && value !== null && typeof value !== 'object') variables[rule.name] = String(value);
          } catch {
            /* not JSON: nothing to capture */
          }
        }
        step = { name: saved.name, method: built.method, url: built.url, status: response.status, ms: response.ms, checks, ok: checks.every((c) => c.ok) };
      } catch (err) {
        step = { name: saved.name, method: built.method, url: built.url, status: 0, ms: 0, checks: [], error: (err as Error).message, ok: false };
      }
    }
    steps.push(step);
    context.onStep?.(step, index);
    if (!step.ok && context.bail) break;
  }
  const passed = steps.filter((s) => s.ok).length;
  return { steps, passed, failed: steps.length - passed };
}
