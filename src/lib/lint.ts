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
}

export interface LintReport {
  issues: LintIssue[];
  counts: Record<Severity, number>;
}

const ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
const label = (op: Operation) => `${op.method.toUpperCase()} ${op.path}`;
const blank = (text: unknown) => typeof text !== 'string' || !text.trim();

/** `rawDoc` is the parsed document (references bundled, not yet resolved). */
export function lintSpec(rawDoc: any, model: ApiModel = buildModel(rawDoc, 'http://localhost/')): LintReport {
  const issues: LintIssue[] = [];
  const add = (severity: Severity, rule: string, where: string, message: string, sectionId?: string) =>
    issues.push({ severity, rule, where, message, sectionId });

  // ── The document as a whole ──
  if (blank(rawDoc?.info?.title)) add('error', 'info-title', 'info', 'The API has no title.', 'intro');
  if (blank(rawDoc?.info?.version)) add('warning', 'info-version', 'info', 'The API has no version.', 'intro');
  if (blank(rawDoc?.info?.description)) add('warning', 'info-description', 'info', 'The API has no description, so the reference opens without an introduction.', 'intro');
  if (!Array.isArray(rawDoc?.servers) || !rawDoc.servers.length) {
    add('warning', 'servers', 'servers', 'No servers are listed, so requests from the console go to the docs page\'s own origin.', 'intro');
  }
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
  for (const tag of undeclaredTags) add('info', 'tag-declared', `tag ${tag}`, 'Used by endpoints but not declared under "tags", so it has no description and no fixed position.', undefined);

  // ── Schemas ──
  const text = JSON.stringify(rawDoc ?? {});
  for (const entry of model.schemas) {
    const where = `schema ${entry.name}`;
    const section = `schema-${entry.slug}`;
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
  if (!model.securitySchemes.length && model.operations.some((o) => o.kind === 'operation')) {
    add('info', 'security-schemes', 'security', 'No security schemes are defined. If the API needs credentials, the console cannot offer to send them.');
  }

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
