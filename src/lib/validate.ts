import { testPattern } from './safeRegex';
import { CIRCULAR, type Operation, type ResponseDef, type Schema } from './openapi';
import { translate as t } from './i18n';
import type { LiveResponse } from './request';

/**
 * Checks a live response against what the spec documents for it: is the
 * status listed, is the content type listed, and does a JSON body fit the
 * schema. The schema check covers the JSON Schema keywords that OpenAPI
 * documents use day to day; unknown keywords are ignored rather than failed.
 */

export interface Issue {
  /** Where in the body, e.g. `data[2].price`; empty for the body as a whole. */
  path: string;
  message: string;
}

export interface Validation {
  /**
   * `match`: the response fits. `mismatch`: it differs (see `issues`).
   * `undocumented`: the spec does not describe this status or content type.
   * `unchecked`: there was nothing to compare against.
   */
  result: 'match' | 'mismatch' | 'undocumented' | 'unchecked';
  summary: string;
  issues: Issue[];
  /** True when more issues were found than are listed. */
  truncated: boolean;
}

const MAX_ISSUES = 25;
const MAX_DEPTH = 40;

const FORMATS: Record<string, RegExp> = {
  'date-time': /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:?\d{2})$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  uri: /^[a-z][a-z0-9+.-]*:\S+$/i,
};

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

const describe = (value: unknown) => {
  const text = JSON.stringify(value);
  return text === undefined ? String(value) : text.length > 40 ? `${text.slice(0, 37)}…` : text;
};

class Collector {
  issues: Issue[] = [];
  count = 0;
  /** A request body may omit read-only properties; a response may omit write-only ones. */
  constructor(readonly direction: 'request' | 'response' = 'response') {}
  add(path: string, message: string) {
    this.count++;
    if (this.issues.length < MAX_ISSUES) this.issues.push({ path, message });
  }
}

function matchesType(value: unknown, type: string): boolean {
  const actual = typeOf(value);
  return actual === type || (type === 'number' && actual === 'integer');
}

/** Number of issues `schema` would raise for `value`, without recording them. */
function probe(value: unknown, schema: Schema, depth: number, direction: Collector['direction']): number {
  const scratch = new Collector(direction);
  check(value, schema, '', scratch, depth);
  return scratch.count;
}

function check(value: unknown, schema: Schema | undefined, path: string, out: Collector, depth: number): void {
  if (!schema || typeof schema !== 'object' || schema[CIRCULAR] || depth > MAX_DEPTH) return;

  if (value === null && (schema.nullable === true || (Array.isArray(schema.type) && schema.type.includes('null')))) return;

  if (Array.isArray(schema.allOf)) for (const part of schema.allOf) check(value, part, path, out, depth + 1);

  for (const key of ['anyOf', 'oneOf'] as const) {
    const variants: Schema[] | undefined = Array.isArray(schema[key]) ? schema[key] : undefined;
    if (!variants?.length) continue;
    const scores = variants.map((v) => probe(value, v, depth + 1, out.direction));
    const passing = scores.filter((n) => n === 0).length;
    if (passing === 0) {
      // Report against the closest variant, which is usually the intended one.
      const best = variants[scores.indexOf(Math.min(...scores))];
      const name = best.title ?? best['x-kagger-ref'];
      const before = out.issues.length;
      check(value, best, path, out, depth + 1);
      if (name && out.issues[before]) out.issues[before].message += ` (closest variant: ${name})`;
    } else if (key === 'oneOf' && passing > 1) {
      out.add(path, `matches ${passing} of the oneOf variants; exactly one is allowed`);
    }
  }

  const types: string[] | undefined = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : undefined;
  if (types && !types.some((t) => matchesType(value, t))) {
    out.add(path, `expected ${types.join(' or ')}, got ${typeOf(value)}`);
    return; // deeper checks would only repeat the same problem
  }

  if (Array.isArray(schema.enum) && !schema.enum.some((e: unknown) => JSON.stringify(e) === JSON.stringify(value))) {
    out.add(path, `${describe(value)} is not one of the allowed values (${schema.enum.map(describe).join(', ')})`);
  }
  if (schema.const !== undefined && JSON.stringify(schema.const) !== JSON.stringify(value)) {
    out.add(path, `expected ${describe(schema.const)}, got ${describe(value)}`);
  }

  if (typeof value === 'number') {
    const exclusiveMin = typeof schema.exclusiveMinimum === 'number' ? schema.exclusiveMinimum : schema.exclusiveMinimum === true ? schema.minimum : undefined;
    const exclusiveMax = typeof schema.exclusiveMaximum === 'number' ? schema.exclusiveMaximum : schema.exclusiveMaximum === true ? schema.maximum : undefined;
    if (typeof exclusiveMin === 'number' && value <= exclusiveMin) out.add(path, `${value} must be greater than ${exclusiveMin}`);
    else if (typeof schema.minimum === 'number' && value < schema.minimum) out.add(path, `${value} is below the minimum of ${schema.minimum}`);
    if (typeof exclusiveMax === 'number' && value >= exclusiveMax) out.add(path, `${value} must be less than ${exclusiveMax}`);
    else if (typeof schema.maximum === 'number' && value > schema.maximum) out.add(path, `${value} is above the maximum of ${schema.maximum}`);
    if (typeof schema.multipleOf === 'number' && schema.multipleOf > 0) {
      const ratio = value / schema.multipleOf;
      if (Math.abs(ratio - Math.round(ratio)) > 1e-9) out.add(path, `${value} is not a multiple of ${schema.multipleOf}`);
    }
  }

  if (typeof value === 'string') {
    const length = [...value].length;
    if (typeof schema.minLength === 'number' && length < schema.minLength) out.add(path, `is ${length} characters long; the minimum is ${schema.minLength}`);
    if (typeof schema.maxLength === 'number' && length > schema.maxLength) out.add(path, `is ${length} characters long; the maximum is ${schema.maxLength}`);
    if (typeof schema.pattern === 'string') {
      // No verdict (null) for a pattern that cannot be compiled or is unsafe to run: not the response's fault.
      if (testPattern(schema.pattern, value) === false) out.add(path, `${describe(value)} does not match the pattern ${schema.pattern}`);
    }
    const format = FORMATS[schema.format as string];
    if (format && !format.test(value)) out.add(path, `${describe(value)} is not a valid ${schema.format}`);
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) out.add(path, `has ${value.length} items; the minimum is ${schema.minItems}`);
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) out.add(path, `has ${value.length} items; the maximum is ${schema.maxItems}`);
    if (schema.items && typeof schema.items === 'object') {
      value.forEach((item, i) => check(item, schema.items, `${path}[${i}]`, out, depth + 1));
    }
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const object = value as Record<string, unknown>;
    const properties: Record<string, Schema> = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
    const at = (key: string) => (path ? `${path}.${key}` : key);
    for (const key of Array.isArray(schema.required) ? (schema.required as string[]) : []) {
      // A write-only property is never sent back, even when required on the way in.
      const exempt = out.direction === 'response' ? properties[key]?.writeOnly : properties[key]?.readOnly;
      if (!(key in object) && !exempt) out.add(at(key), 'is required but missing');
    }
    for (const [key, child] of Object.entries(object)) {
      if (properties[key]) check(child, properties[key], at(key), out, depth + 1);
      else if (schema.additionalProperties === false) out.add(at(key), 'is not a documented property');
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        check(child, schema.additionalProperties, at(key), out, depth + 1);
      }
    }
  }
}

/** Validates a parsed JSON value against a (dereferenced) schema. */
export function validateSchema(
  value: unknown,
  schema: Schema | undefined,
  direction: 'request' | 'response' = 'response',
): { issues: Issue[]; total: number } {
  const out = new Collector(direction);
  check(value, schema, '', out, 0);
  return { issues: out.issues, total: out.count };
}

/** The documented response for a status: exact code, then a range such as `2XX`, then `default`. */
export function findResponse(op: Operation, status: number): ResponseDef | undefined {
  const code = String(status);
  return (
    op.responses.find((r) => r.status === code) ??
    op.responses.find((r) => r.status.toUpperCase() === `${code[0]}XX`) ??
    op.responses.find((r) => r.status === 'default')
  );
}

const mimeOf = (contentType: string) => contentType.split(';')[0].trim().toLowerCase();

function mediaMatches(documented: string, actual: string): boolean {
  const pattern = mimeOf(documented);
  if (pattern === actual || pattern === '*/*') return true;
  if (pattern.endsWith('/*')) return actual.startsWith(pattern.slice(0, -1));
  // `application/problem+json` is still JSON as far as an `application/json` entry goes.
  return /json/.test(pattern) && /json/.test(actual);
}

export function validateResponse(op: Operation, res: LiveResponse): Validation {
  const none = { issues: [], truncated: false };
  if (!op.responses.length) return { result: 'unchecked', summary: t('The spec documents no responses for this endpoint.'), ...none };

  const documented = findResponse(op, res.status);
  if (!documented) {
    return {
      result: 'undocumented',
      summary: t('Status {status} is not documented for this endpoint (documented: {list}).', { status: res.status, list: op.responses.map((r) => r.status).join(', ') }),
      ...none,
    };
  }
  const status = documented.status;

  if (!documented.content.length) {
    return res.size > 0
      ? { result: 'mismatch', summary: t('A body was returned, but the documented {status} response has none.', { status }), ...none }
      : { result: 'match', summary: t('Matches the documented {status} response.', { status }), ...none };
  }
  if (!res.size) return { result: 'mismatch', summary: t('The body is empty, but the documented {status} response has one.', { status }), ...none };

  const actual = mimeOf(res.contentType);
  const media = documented.content.find((m) => mediaMatches(m.contentType, actual));
  if (!media) {
    return {
      result: 'undocumented',
      summary: t('Content type {type} is not listed for the documented {status} response (documented: {list}).', { type: actual || '(none)', status, list: documented.content.map((m) => m.contentType).join(', ') }),
      ...none,
    };
  }
  if (!media.schema || res.kind !== 'text' || !/json/.test(actual)) {
    return { result: 'match', summary: t('Status and content type match the documented {status} response.', { status }), ...none };
  }

  let body: unknown;
  try {
    body = JSON.parse(res.body);
  } catch {
    return { result: 'mismatch', summary: t('The body is labelled as JSON but could not be parsed.'), ...none };
  }
  const { issues, total } = validateSchema(body, media.schema);
  if (!total) return { result: 'match', summary: t('Matches the documented {status} response.', { status }), ...none };
  return {
    result: 'mismatch',
    summary: t(total === 1 ? '{n} difference from the documented {status} response.' : '{n} differences from the documented {status} response.', { n: total, status }),
    issues,
    truncated: total > issues.length,
  };
}
