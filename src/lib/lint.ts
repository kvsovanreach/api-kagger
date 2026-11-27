import { buildModel, type ApiModel, type Operation } from './openapi';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Checks a spec for the things that make its reference worse to read or its
 * console harder to use: missing descriptions and examples, undocumented
 * responses, parameters that do not match their path, and so on. It is about
 * documentation quality, not about validating the document against the
 * OpenAPI schema.
 */

export type Severity = 'error' | 'warning' | 'info';

export interface LintIssue {
  severity: Severity;
  /** Stable rule id, e.g. `operation-summary`. */
  rule: string;
  message: string;
  /** What the issue is about, for humans: `GET /pets/{id}`, `schema Pet`. */
  where: string;
  /** Section of the rendered page to jump to, when there is one. */
  sectionId?: string;
  /** Keys leading to the thing in the document, e.g. `['paths', '/pets', 'get']`. See `locate`. */
  pointer: string[];
}

export interface LintReport {
  issues: LintIssue[];
  counts: Record<Severity, number>;
}

/** Every built-in rule and the severity it reports at in the `recommended` preset. */
export const BUILT_IN_RULES: Record<string, Severity> = {
  'info-title': 'error',
  'info-version': 'warning',
  'info-description': 'warning',
  servers: 'warning',
  'no-operations': 'error',
  'operation-summary': 'warning',
  'operation-description': 'info',
  'operation-id': 'info',
  'operation-id-unique': 'error',
  'operation-tags': 'info',
  'path-params': 'error',
  'parameter-description': 'info',
  'parameter-schema': 'warning',
  'request-body-content': 'warning',
  'request-body-schema': 'warning',
  'request-body-missing': 'info',
  responses: 'error',
  'success-response': 'warning',
  'error-response': 'info',
  'response-description': 'error',
  'response-schema': 'warning',
  'security-defined': 'error',
  'deprecation-note': 'info',
  'tag-declared': 'info',
  'schema-unused': 'info',
  'schema-descriptions': 'info',
  'schema-required': 'warning',
  'security-schemes': 'info',
};

export type Casing = 'camel' | 'snake' | 'kebab' | 'pascal';

/** A rule of your own: pick the things to look at, name a field, and say what it must look like. */
export interface CustomRule {
  id: string;
  /** Default `warning`. */
  severity?: Severity;
  /** What to check, once per item. */
  target: 'info' | 'tag' | 'path' | 'operation' | 'parameter' | 'response' | 'schema' | 'property';
  /** Dot path inside the item, e.g. `summary`, `schema.format`, `x-owner`. Defaults to the item's name. */
  field?: string;
  /** The field must be present and not blank. This is the check when no other is given. */
  required?: boolean;
  /** A regular expression the value must match. */
  pattern?: string;
  /** A regular expression the value must not match. */
  notPattern?: string;
  casing?: Casing;
  /** The value must be one of these. */
  enum?: unknown[];
  minLength?: number;
  maxLength?: number;
  /** Only check items that match all of these. */
  when?: { method?: string | string[]; path?: string; tag?: string | string[]; in?: string | string[] };
  /** Shown when the check fails. `{field}` and `{value}` are filled in. */
  message?: string;
}

export interface LintConfig {
  /** `recommended` (the default), `strict` (suggestions become warnings, warnings become errors) or `minimal` (errors only). */
  extends?: 'recommended' | 'strict' | 'minimal';
  /** Change a rule's severity, or turn it `off`. Works for built-in and custom rules. */
  rules?: Record<string, Severity | 'off'>;
  custom?: CustomRule[];
}

/** The spec field that silences rules: `true` for all of them, or a list of rule ids. */
export const IGNORE = 'x-kagger-lint-ignore';

const SEVERITIES = ['error', 'warning', 'info'];
const TARGETS = ['info', 'tag', 'path', 'operation', 'parameter', 'response', 'schema', 'property'];
const CASINGS: Record<Casing, RegExp> = {
  camel: /^[a-z][a-zA-Z0-9]*$/,
  snake: /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/,
  kebab: /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/,
  pascal: /^[A-Z][a-zA-Z0-9]*$/,
};

/** Problems with a lint config, in words. Empty when it is fine. */
export function checkLintConfig(config: unknown): string[] {
  const problems: string[] = [];
  if (!config || typeof config !== 'object' || Array.isArray(config)) return ['The lint config must be an object.'];
  const c = config as Record<string, any>;
  for (const key of Object.keys(c)) if (!['extends', 'rules', 'custom'].includes(key)) problems.push(`Unknown setting "${key}". Use extends, rules or custom.`);
  if (c.extends !== undefined && !['recommended', 'strict', 'minimal'].includes(c.extends)) problems.push('"extends" must be recommended, strict or minimal.');
  const custom: any[] = Array.isArray(c.custom) ? c.custom : [];
  if (c.custom !== undefined && !Array.isArray(c.custom)) problems.push('"custom" must be a list of rules.');
  const ids = new Set<string>();
  custom.forEach((rule, i) => {
    const name = typeof rule?.id === 'string' && rule.id ? `Custom rule "${rule.id}"` : `Custom rule ${i + 1}`;
    if (typeof rule?.id !== 'string' || !rule.id) problems.push(`${name} needs an id.`);
    else if (rule.id in BUILT_IN_RULES) problems.push(`${name} has the id of a built-in rule.`);
    else if (ids.has(rule.id)) problems.push(`${name} is defined twice.`);
    else ids.add(rule.id);
    if (!TARGETS.includes(rule?.target)) problems.push(`${name}: "target" must be one of ${TARGETS.join(', ')}.`);
    if (rule?.severity !== undefined && !SEVERITIES.includes(rule.severity)) problems.push(`${name}: "severity" must be error, warning or info.`);
    if (rule?.casing !== undefined && !(rule.casing in CASINGS)) problems.push(`${name}: "casing" must be camel, snake, kebab or pascal.`);
    for (const key of ['pattern', 'notPattern']) {
      if (rule?.[key] === undefined) continue;
      try {
        new RegExp(rule[key]);
      } catch {
        problems.push(`${name}: "${key}" is not a valid regular expression.`);
      }
    }
    if (rule?.when?.path !== undefined) {
      try {
        new RegExp(rule.when.path);
      } catch {
        problems.push(`${name}: "when.path" is not a valid regular expression.`);
      }
    }
  });
  if (c.rules !== undefined && (typeof c.rules !== 'object' || !c.rules || Array.isArray(c.rules))) problems.push('"rules" must map rule ids to error, warning, info or off.');
  else
    for (const [id, level] of Object.entries(c.rules ?? {})) {
      if (!(id in BUILT_IN_RULES) && !ids.has(id)) problems.push(`"rules" names "${id}", which is not a rule.`);
      if (![...SEVERITIES, 'off'].includes(level as string)) problems.push(`Rule "${id}" must be error, warning, info or off.`);
    }
  return problems;
}

const list = <T,>(value: T | T[] | undefined): T[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
const dig = (subject: any, path: string) => path.split('.').reduce((at, key) => (at === null || at === undefined ? undefined : at[key]), subject);

/** Why `value` breaks `rule`, or null when it passes. */
function failure(rule: CustomRule, value: unknown, field: string): string | null {
  const missing = value === undefined || value === null || (typeof value === 'string' && !value.trim());
  const checks = rule.pattern !== undefined || rule.notPattern !== undefined || rule.casing || rule.enum || rule.minLength !== undefined || rule.maxLength !== undefined;
  if (missing) return rule.required || !checks ? `"${field}" is missing.` : null;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (rule.pattern !== undefined && !new RegExp(rule.pattern).test(text)) return `"${field}" is "${text}", which does not match ${rule.pattern}.`;
  if (rule.notPattern !== undefined && new RegExp(rule.notPattern).test(text)) return `"${field}" is "${text}", which must not match ${rule.notPattern}.`;
  if (rule.casing && !CASINGS[rule.casing].test(text)) return `"${field}" is "${text}", which is not ${rule.casing} case.`;
  if (rule.enum && !rule.enum.some((allowed) => JSON.stringify(allowed) === JSON.stringify(value))) return `"${field}" is "${text}", which is not one of ${rule.enum.map((v) => JSON.stringify(v)).join(', ')}.`;
  if (rule.minLength !== undefined && text.length < rule.minLength) return `"${field}" is shorter than ${rule.minLength} characters.`;
  if (rule.maxLength !== undefined && text.length > rule.maxLength) return `"${field}" is longer than ${rule.maxLength} characters.`;
  return null;
}

const ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
const label = (op: Operation) => `${op.method.toUpperCase()} ${op.path}`;
const blank = (text: unknown) => typeof text !== 'string' || !text.trim();

/** `rawDoc` is the parsed document (references bundled, not yet resolved). */
export function lintSpec(rawDoc: any, model: ApiModel = buildModel(rawDoc, 'http://localhost/'), config: LintConfig = {}): LintReport {
  const issues: LintIssue[] = [];
  const preset = config.extends ?? 'recommended';
  const customIds = new Set((config.custom ?? []).map((rule) => rule.id));
  /** Where a rule ends up after the preset and the `rules` overrides; null when it is off. */
  const level = (rule: string, severity: Severity): Severity | null => {
    const set = config.rules?.[rule];
    if (set === 'off') return null;
    if (set) return set;
    // Presets only move the built-in rules; a custom rule keeps the severity it was written with.
    if (customIds.has(rule)) return severity;
    if (preset === 'strict') return severity === 'info' ? 'warning' : 'error';
    if (preset === 'minimal') return severity === 'error' ? 'error' : null;
    return severity;
  };
  const ignoredEverywhere = rawDoc?.[IGNORE];
  /** `x-kagger-lint-ignore` of the thing being checked right now. */
  let ignoredHere: unknown;
  /** Where in the document the thing being checked right now lives. */
  let here: string[] = ['info'];
  const ignored = (rule: string) => [ignoredEverywhere, ignoredHere].some((mark) => mark === true || (Array.isArray(mark) && mark.includes(rule)));
  const add = (severity: Severity, rule: string, where: string, message: string, sectionId?: string) => {
    const at = level(rule, severity);
    if (at && !ignored(rule)) issues.push({ severity: at, rule, where, message, sectionId, pointer: here });
  };

  // ── The document as a whole ──
  if (blank(rawDoc?.info?.title)) add('error', 'info-title', 'info', 'The API has no title.', 'intro');
  if (blank(rawDoc?.info?.version)) add('warning', 'info-version', 'info', 'The API has no version.', 'intro');
  if (blank(rawDoc?.info?.description)) add('warning', 'info-description', 'info', 'The API has no description, so the reference opens without an introduction.', 'intro');
  here = ['servers'];
  if (!Array.isArray(rawDoc?.servers) || !rawDoc.servers.length) {
    add('warning', 'servers', 'servers', 'No servers are listed, so requests from the console go to the docs page\'s own origin.', 'intro');
  }
  here = ['paths'];
  if (!model.operations.length) add('error', 'no-operations', 'paths', 'The spec defines no endpoints.');

  const declaredTags = new Set((Array.isArray(rawDoc?.tags) ? rawDoc.tags : []).map((t: any) => t?.name));
  const schemes = new Set(model.securitySchemes.map((s) => s.key));
  const seenIds = new Map<string, Operation>();
  const undeclaredTags = new Set<string>();

  // ── Each operation ──
  for (const op of model.operations) {
    const where = op.kind === 'webhook' ? `webhook ${op.path}` : label(op);
    const section = `op-${op.id}`;
    const raw = op.kind === 'webhook' ? rawDoc?.webhooks?.[op.path]?.[op.method] : rawDoc?.paths?.[op.path]?.[op.method];
    ignoredHere = raw?.[IGNORE];
    here = [op.kind === 'webhook' ? 'webhooks' : 'paths', op.path, op.method];

    if (blank(op.summary)) add('warning', 'operation-summary', where, 'No summary. The sidebar and search fall back to the raw path.', section);
    if (blank(op.description)) add('info', 'operation-description', where, 'No description.', section);
    if (!op.operationId) add('info', 'operation-id', where, 'No operationId, so links to this endpoint are built from its method and path.', section);
    else if (seenIds.has(op.operationId)) {
      add('error', 'operation-id-unique', where, `operationId "${op.operationId}" is also used by ${label(seenIds.get(op.operationId)!)}.`, section);
    } else seenIds.set(op.operationId, op);
    if (!Array.isArray(raw?.tags) || !raw.tags.length) {
      if (op.kind === 'operation') add('info', 'operation-tags', where, 'No tag, so it is listed under "General".', section);
    } else for (const tag of raw.tags) if (!declaredTags.has(tag)) undeclaredTags.add(String(tag));

    // Path parameters must line up with the template.
    if (op.kind === 'operation') {
      const inTemplate = [...op.path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
      const declared = op.parameters.filter((p) => p.in === 'path').map((p) => p.name);
      for (const name of inTemplate) if (!declared.includes(name)) add('error', 'path-params', where, `The path has {${name}} but no path parameter named "${name}" is defined.`, section);
      for (const name of declared) if (!inTemplate.includes(name)) add('error', 'path-params', where, `Path parameter "${name}" is defined but the path has no {${name}}.`, section);
    }
    for (const p of op.parameters) {
      if (blank(p.description) && blank(p.schema?.description)) add('info', 'parameter-description', where, `Parameter "${p.name}" (${p.in}) has no description.`, section);
      if (!p.schema) add('warning', 'parameter-schema', where, `Parameter "${p.name}" (${p.in}) has no schema, so its type is unknown.`, section);
    }

    if (op.requestBody) {
      if (!op.requestBody.content.length) add('warning', 'request-body-content', where, 'The request body lists no content types.', section);
      for (const media of op.requestBody.content) {
        if (!media.schema) add('warning', 'request-body-schema', where, `The ${media.contentType} request body has no schema.`, section);
      }
    } else if (['post', 'put', 'patch'].includes(op.method) && op.kind === 'operation') {
      add('info', 'request-body-missing', where, `A ${op.method.toUpperCase()} with no request body documented.`, section);
    }

    if (!op.responses.length) add('error', 'responses', where, 'No responses are documented.', section);
    else {
      if (!op.responses.some((r) => /^[23]|^default$/i.test(r.status))) add('warning', 'success-response', where, 'No successful (2xx or 3xx) response is documented.', section);
      if (op.kind === 'operation' && !op.responses.some((r) => /^[45]|^default$/i.test(r.status))) {
        add('info', 'error-response', where, 'No error (4xx or 5xx) response is documented.', section);
      }
      for (const r of op.responses) {
        if (blank(r.description)) add('error', 'response-description', where, `Response ${r.status} has no description (the spec requires one).`, section);
        for (const media of r.content) {
          if (!media.schema && media.example === undefined) add('warning', 'response-schema', where, `Response ${r.status} (${media.contentType}) has neither a schema nor an example.`, section);
        }
      }
    }
    for (const requirement of op.security) {
      for (const key of requirement) if (!schemes.has(key)) add('error', 'security-defined', where, `Uses security scheme "${key}", which is not defined in components.securitySchemes.`, section);
    }
    if (op.deprecated && !/deprecat|replac|instead|use /i.test(`${op.description ?? ''}`)) {
      add('info', 'deprecation-note', where, 'Marked deprecated without saying what to use instead.', section);
    }
  }
  ignoredHere = undefined;
  here = ['tags'];
  for (const tag of undeclaredTags) add('info', 'tag-declared', `tag ${tag}`, 'Used by endpoints but not declared under "tags", so it has no description and no fixed position.', undefined);

  // ── Schemas ──
  const text = JSON.stringify(rawDoc ?? {});
  for (const entry of model.schemas) {
    const where = `schema ${entry.name}`;
    const section = `schema-${entry.slug}`;
    ignoredHere = entry.schema?.[IGNORE];
    here = ['components', 'schemas', entry.name];
    const uses = text.split(`"#/components/schemas/${entry.name}"`).length - 1;
    if (!uses) add('info', 'schema-unused', where, 'Defined but never referenced.', section);
    const properties = Object.entries<any>(entry.schema.properties ?? {});
    const undescribed = properties.filter(([, p]) => blank(p?.description) && !p?.['x-kagger-ref']).map(([name]) => name);
    if (properties.length >= 3 && undescribed.length === properties.length) {
      add('info', 'schema-descriptions', where, `None of its ${properties.length} properties has a description.`, section);
    }
    const required: unknown[] = Array.isArray(entry.schema.required) ? entry.schema.required : [];
    for (const name of required) {
      if (typeof name === 'string' && entry.schema.properties && !(name in entry.schema.properties) && !entry.schema.allOf) {
        add('warning', 'schema-required', where, `Lists "${name}" as required, but has no such property.`, section);
      }
    }
  }
  ignoredHere = undefined;
  here = ['components', 'securitySchemes'];
  if (!model.securitySchemes.length && model.operations.some((o) => o.kind === 'operation')) {
    add('info', 'security-schemes', 'security', 'No security schemes are defined. If the API needs credentials, the console cannot offer to send them.');
  }

  // ── Rules from the config ──
  for (const rule of config.custom ?? []) {
    const methods = list(rule.when?.method).map((m) => m.toLowerCase());
    const tags = list(rule.when?.tag);
    const places = list(rule.when?.in);
    const pathFilter = rule.when?.path !== undefined ? new RegExp(rule.when.path) : null;
    const applies = (op: Operation) =>
      (!methods.length || methods.includes(op.method)) && (!tags.length || op.tags.some((tag) => tags.includes(tag))) && (!pathFilter || pathFilter.test(op.path));
    const check = (subject: any, fallbackField: string, where: string, pointer: string[], sectionId?: string, ignore?: unknown) => {
      const field = rule.field ?? fallbackField;
      const problem = failure(rule, dig(subject, field), field);
      if (!problem) return;
      ignoredHere = ignore;
      here = pointer;
      const value = dig(subject, field);
      const message = rule.message?.replace(/\{field\}/g, field).replace(/\{value\}/g, value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value));
      add(rule.severity ?? 'warning', rule.id, where, message ?? problem, sectionId);
    };

    if (rule.target === 'info') check(rawDoc?.info ?? {}, 'title', 'info', ['info'], 'intro');
    if (rule.target === 'tag') for (const [index, tag] of (Array.isArray(rawDoc?.tags) ? rawDoc.tags : []).entries()) check(tag, 'name', `tag ${tag?.name}`, ['tags', String(index)]);
    if (rule.target === 'path') {
      for (const path of Object.keys(rawDoc?.paths ?? {})) {
        if (pathFilter && !pathFilter.test(path)) continue;
        check({ path, ...rawDoc.paths[path] }, 'path', path, ['paths', path], undefined, rawDoc.paths[path]?.[IGNORE]);
      }
    }
    if (['operation', 'parameter', 'response'].includes(rule.target)) {
      for (const op of model.operations) {
        if (op.kind !== 'operation' || !applies(op)) continue;
        const raw = rawDoc?.paths?.[op.path]?.[op.method] ?? {};
        const where = label(op);
        const section = `op-${op.id}`;
        const at = ['paths', op.path, op.method];
        if (rule.target === 'operation') check({ ...raw, method: op.method, path: op.path }, 'operationId', where, at, section, raw[IGNORE]);
        if (rule.target === 'parameter') {
          for (const p of op.parameters) {
            if (places.length && !places.includes(p.in)) continue;
            check(p, 'name', `${where}, parameter "${p.name}"`, at, section, raw[IGNORE]);
          }
        }
        if (rule.target === 'response') for (const r of op.responses) check(r, 'description', `${where}, response ${r.status}`, [...at, 'responses', r.status], section, raw[IGNORE]);
      }
    }
    if (rule.target === 'schema' || rule.target === 'property') {
      for (const entry of model.schemas) {
        const section = `schema-${entry.slug}`;
        if (rule.target === 'schema') check({ ...entry.schema, name: entry.name }, 'name', `schema ${entry.name}`, ['components', 'schemas', entry.name], section, entry.schema?.[IGNORE]);
        else {
          for (const [name, property] of Object.entries<any>(entry.schema?.properties ?? {})) {
            check({ ...property, name }, 'name', `schema ${entry.name}.${name}`, ['components', 'schemas', entry.name, 'properties', name], section, entry.schema?.[IGNORE]);
          }
        }
      }
    }
  }
  ignoredHere = undefined;

  issues.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const counts = { error: 0, warning: 0, info: 0 };
  for (const issue of issues) counts[issue.severity]++;
  return { issues, counts };
}

/** "2 errors, 5 warnings, 9 suggestions", or "no problems found". */
export function summarize(counts: Record<Severity, number>): string {
  const part = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : null);
  const parts = [part(counts.error, 'error', 'errors'), part(counts.warning, 'warning', 'warnings'), part(counts.info, 'suggestion', 'suggestions')].filter(Boolean);
  return parts.length ? parts.join(', ') : 'no problems found';
}
