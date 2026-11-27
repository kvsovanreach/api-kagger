import { CIRCULAR, type ApiModel, type Operation, type Param, type Schema } from './openapi';

/**
 * Compares two versions of an API and lists what changed for the people
 * calling it: what was added, what was removed or deprecated, and above all
 * what would break an existing client.
 */

export type ChangeKind = 'breaking' | 'changed' | 'deprecated' | 'added';

export interface Change {
  kind: ChangeKind;
  /** `GET /pets/{id}`, or `API` for changes to the document as a whole. */
  where: string;
  message: string;
  /** Section of the new version's page to jump to, when it still exists. */
  sectionId?: string;
}

export interface DiffReport {
  from: string;
  to: string;
  changes: Change[];
  counts: Record<ChangeKind, number>;
}

const ORDER: Record<ChangeKind, number> = { breaking: 0, deprecated: 1, changed: 2, added: 3 };
const opKey = (op: Operation) => `${op.kind} ${op.method} ${op.path}`;
const label = (op: Operation) => (op.kind === 'webhook' ? `webhook ${op.path}` : `${op.method.toUpperCase()} ${op.path}`);

function typeName(schema: Schema | undefined): string {
  if (!schema || typeof schema !== 'object') return 'any';
  const type = Array.isArray(schema.type) ? schema.type.filter((t: string) => t !== 'null').join(' | ') : schema.type;
  if (type === 'array' || schema.items) return `${typeName(schema.items)}[]`;
  if (type) return schema.format ? `${type} (${schema.format})` : type;
  if (schema.properties || schema.allOf) return 'object';
  if (schema.oneOf || schema.anyOf) return 'one of several';
  return 'any';
}

const flat = (schema: Schema | undefined): Schema => {
  if (!schema || !Array.isArray(schema.allOf)) return schema ?? {};
  const merged: Schema = { ...schema, properties: { ...(schema.properties ?? {}) }, required: [...(schema.required ?? [])] };
  for (const part of schema.allOf) {
    const p = flat(part);
    Object.assign(merged.properties, p.properties ?? {});
    merged.required.push(...(p.required ?? []));
    merged.type ??= p.type;
  }
  return merged;
};

/**
 * Differences between two schemas. `direction` decides what breaks: a client
 * sending a `request` breaks when more is demanded of it; a client reading a
 * `response` breaks when something it relied on goes away.
 */
function diffSchema(before: Schema | undefined, after: Schema | undefined, direction: 'request' | 'response', path: string, out: (kind: ChangeKind, message: string) => void, depth = 0): void {
  if (!before || !after || depth > 6 || before[CIRCULAR] || after[CIRCULAR]) return;
  const a = flat(before);
  const b = flat(after);
  const at = path ? `\`${path}\`` : 'the body';

  if (typeName(a) !== typeName(b)) {
    out('breaking', `${at} changed type from ${typeName(a)} to ${typeName(b)}.`);
    return;
  }
  if (Array.isArray(a.enum) && Array.isArray(b.enum)) {
    const gone = a.enum.filter((v: unknown) => !b.enum.includes(v));
    const fresh = b.enum.filter((v: unknown) => !a.enum.includes(v));
    // A removed value breaks whoever sends it; a new value breaks whoever must handle every case.
    if (gone.length) out(direction === 'request' ? 'breaking' : 'changed', `${at} no longer allows ${gone.map((v: unknown) => JSON.stringify(v)).join(', ')}.`);
    if (fresh.length) out(direction === 'response' ? 'changed' : 'added', `${at} now also allows ${fresh.map((v: unknown) => JSON.stringify(v)).join(', ')}.`);
  } else if (!Array.isArray(a.enum) && Array.isArray(b.enum) && direction === 'request') {
    out('breaking', `${at} is now restricted to ${b.enum.map((v: unknown) => JSON.stringify(v)).join(', ')}.`);
  }
  if (a.items || b.items) diffSchema(a.items, b.items, direction, `${path}[]`, out, depth + 1);

  const before_ = a.properties ?? {};
  const after_ = b.properties ?? {};
  const requiredBefore = new Set<string>(a.required ?? []);
  const requiredAfter = new Set<string>(b.required ?? []);
  const child = (name: string) => (path ? `${path}.${name}` : name);
  for (const name of Object.keys(before_)) {
    if (!(name in after_)) {
      out(direction === 'response' ? 'breaking' : 'changed', `\`${child(name)}\` was removed${direction === 'request' ? ' and is no longer accepted' : ''}.`);
    } else {
      if (direction === 'request' && !requiredBefore.has(name) && requiredAfter.has(name)) out('breaking', `\`${child(name)}\` is now required.`);
      if (direction === 'request' && requiredBefore.has(name) && !requiredAfter.has(name)) out('changed', `\`${child(name)}\` is no longer required.`);
      if (direction === 'response' && requiredBefore.has(name) && !requiredAfter.has(name)) out('changed', `\`${child(name)}\` may now be absent.`);
      if (!before_[name]?.deprecated && after_[name]?.deprecated) out('deprecated', `\`${child(name)}\` is deprecated.`);
      diffSchema(before_[name], after_[name], direction, child(name), out, depth + 1);
    }
  }
  for (const name of Object.keys(after_)) {
    if (name in before_) continue;
    if (direction === 'request' && requiredAfter.has(name) && !after_[name]?.readOnly) out('breaking', `\`${child(name)}\` was added and is required.`);
    else out('added', `\`${child(name)}\` was added.`);
  }
}

const paramLabel = (p: Param) => `${p.in} parameter \`${p.name}\``;

function diffOperation(before: Operation, after: Operation, out: (kind: ChangeKind, message: string) => void): void {
  if (!before.deprecated && after.deprecated) out('deprecated', 'Deprecated.');
  if (before.deprecated && !after.deprecated) out('changed', 'No longer deprecated.');

  // Parameters
  const key = (p: Param) => `${p.in}:${p.name}`;
  const paramsAfter = new Map(after.parameters.map((p) => [key(p), p]));
  const paramsBefore = new Map(before.parameters.map((p) => [key(p), p]));
  for (const [k, p] of paramsBefore) {
    const next = paramsAfter.get(k);
    if (!next) out('changed', `The ${paramLabel(p)} was removed.`);
    else {
      if (!p.required && next.required) out('breaking', `The ${paramLabel(p)} is now required.`);
      if (p.required && !next.required) out('changed', `The ${paramLabel(p)} is no longer required.`);
      if (!p.deprecated && next.deprecated) out('deprecated', `The ${paramLabel(p)} is deprecated.`);
      diffSchema(p.schema, next.schema, 'request', p.name, out);
    }
  }
  for (const [k, p] of paramsAfter) {
    if (!paramsBefore.has(k)) out(p.required ? 'breaking' : 'added', `The ${paramLabel(p)} was added${p.required ? ' and is required' : ''}.`);
  }

  // Request body
  const bodyBefore = before.requestBody;
  const bodyAfter = after.requestBody;
  if (!bodyBefore && bodyAfter) out(bodyAfter.required ? 'breaking' : 'added', `A request body was added${bodyAfter.required ? ' and is required' : ''}.`);
  else if (bodyBefore && !bodyAfter) out('changed', 'The request body was removed.');
  else if (bodyBefore && bodyAfter) {
    if (!bodyBefore.required && bodyAfter.required) out('breaking', 'The request body is now required.');
    for (const media of bodyBefore.content) {
      const next = bodyAfter.content.find((m) => m.contentType === media.contentType);
      if (!next) out('breaking', `Request content type ${media.contentType} is no longer accepted.`);
      else diffSchema(media.schema, next.schema, 'request', '', (kind, message) => out(kind, `Request: ${message}`));
    }
    for (const media of bodyAfter.content) {
      if (!bodyBefore.content.some((m) => m.contentType === media.contentType)) out('added', `Request content type ${media.contentType} is now accepted.`);
    }
  }

  // Responses
  for (const response of before.responses) {
    const next = after.responses.find((r) => r.status === response.status);
    if (!next) {
      out(/^2/.test(response.status) ? 'breaking' : 'changed', `Response ${response.status} is no longer documented.`);
      continue;
    }
    for (const media of response.content) {
      const nextMedia = next.content.find((m) => m.contentType === media.contentType);
      if (!nextMedia) out('breaking', `Response ${response.status} no longer comes as ${media.contentType}.`);
      else diffSchema(media.schema, nextMedia.schema, 'response', '', (kind, message) => out(kind, `Response ${response.status}: ${message}`));
    }
  }
  for (const response of after.responses) {
    if (!before.responses.some((r) => r.status === response.status)) out('added', `Response ${response.status} is now documented.`);
  }

  // Security
  const secBefore = JSON.stringify(before.security);
  const secAfter = JSON.stringify(after.security);
  if (secBefore !== secAfter) {
    if (!before.security.length && after.security.length) out('breaking', `Credentials are now required (${after.security.map((r) => r.join(' + ')).join(' or ')}).`);
    else if (before.security.length && !after.security.length) out('changed', 'Credentials are no longer required.');
    else out('changed', `Accepted credentials changed to ${after.security.map((r) => r.join(' + ')).join(' or ')}.`);
  }
}

export function diffModels(before: ApiModel, after: ApiModel): DiffReport {
  const changes: Change[] = [];
  const beforeOps = new Map(before.operations.map((op) => [opKey(op), op]));
  const afterOps = new Map(after.operations.map((op) => [opKey(op), op]));

  for (const [key, op] of beforeOps) {
    const next = afterOps.get(key);
    if (!next) changes.push({ kind: 'breaking', where: label(op), message: `${op.kind === 'webhook' ? 'Webhook' : 'Endpoint'} removed${op.summary ? ` (${op.summary})` : ''}.` });
    else diffOperation(op, next, (kind, message) => changes.push({ kind, where: label(next), message, sectionId: `op-${next.id}` }));
  }
  for (const [key, op] of afterOps) {
    if (!beforeOps.has(key)) changes.push({ kind: 'added', where: label(op), message: `New ${op.kind === 'webhook' ? 'webhook' : 'endpoint'}${op.summary ? `: ${op.summary}` : ''}.`, sectionId: `op-${op.id}` });
  }

  const serversBefore = new Set(before.servers.map((s) => s.url));
  const serversAfter = new Set(after.servers.map((s) => s.url));
  for (const url of serversBefore) if (!serversAfter.has(url)) changes.push({ kind: 'changed', where: 'API', message: `Server ${url} was removed.` });
  for (const url of serversAfter) if (!serversBefore.has(url)) changes.push({ kind: 'added', where: 'API', message: `Server ${url} was added.` });

  changes.sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  const counts = { breaking: 0, changed: 0, deprecated: 0, added: 0 };
  for (const change of changes) counts[change.kind]++;
  return { from: before.version, to: after.version, changes, counts };
}

const HEADINGS: Record<ChangeKind, string> = { breaking: 'Breaking changes', deprecated: 'Deprecated', changed: 'Changed', added: 'Added' };

export function summarizeDiff(counts: Record<ChangeKind, number>): string {
  const parts = [
    counts.breaking && `${counts.breaking} breaking`,
    counts.deprecated && `${counts.deprecated} deprecated`,
    counts.changed && `${counts.changed} changed`,
    counts.added && `${counts.added} added`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'no changes';
}

/** The report as a Markdown changelog entry. */
export function renderChangelog(report: DiffReport): string {
  const lines = [`## ${report.to || 'New version'}${report.from ? ` (since ${report.from})` : ''}`, ''];
  if (!report.changes.length) return `${lines.join('\n')}No changes to the API.\n`;
  for (const kind of ['breaking', 'deprecated', 'changed', 'added'] as const) {
    const group = report.changes.filter((c) => c.kind === kind);
    if (!group.length) continue;
    lines.push(`### ${HEADINGS[kind]}`, '');
    // One bullet per endpoint, with its changes beneath when there are several.
    const byWhere = new Map<string, string[]>();
    for (const change of group) byWhere.set(change.where, [...(byWhere.get(change.where) ?? []), change.message]);
    for (const [where, messages] of byWhere) {
      if (messages.length === 1) lines.push(`- **${where}** — ${messages[0]}`);
      else lines.push(`- **${where}**`, ...messages.map((m) => `  - ${m}`));
    }
    lines.push('');
  }
  return lines.join('\n');
}

export { HEADINGS as CHANGE_HEADINGS };
