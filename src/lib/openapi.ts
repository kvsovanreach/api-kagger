import YAML from 'yaml';
import { bundleExternalRefs } from '../../shared/external-refs.mjs';
import { convertSwagger2 } from './swagger2';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Schema = Record<string, any>;

export const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'] as const;
export type HttpMethod = (typeof METHODS)[number];

export interface Param {
  name: string;
  in: 'query' | 'header' | 'path' | 'cookie';
  required: boolean;
  description?: string;
  deprecated?: boolean;
  schema?: Schema;
  example?: unknown;
}

export interface Media {
  contentType: string;
  schema?: Schema;
  example?: unknown;
}

export interface ResponseDef {
  status: string;
  description?: string;
  content: Media[];
}

export interface RequestBody {
  required: boolean;
  description?: string;
  content: Media[];
}

export interface SecurityScheme {
  key: string;
  type: string;
  scheme?: string;
  in?: string;
  name?: string;
  description?: string;
}

export interface Operation {
  id: string;
  method: HttpMethod;
  path: string;
  operationId?: string;
  summary?: string;
  description?: string;
  tags: string[];
  deprecated: boolean;
  parameters: Param[];
  requestBody?: RequestBody;
  responses: ResponseDef[];
  /** Alternative requirements; each lists the scheme keys that must all be present. Empty = public. */
  security: string[][];
}

export interface TagGroup {
  name: string;
  slug: string;
  description?: string;
  operations: Operation[];
}

export interface Server {
  url: string;
  description?: string;
}

export interface ApiModel {
  title: string;
  version: string;
  description?: string;
  specVersion: string;
  servers: Server[];
  groups: TagGroup[];
  operations: Operation[];
  securitySchemes: SecurityScheme[];
}

export const REF_NAME = 'x-kagger-ref';
export const CIRCULAR = 'x-kagger-circular';

const slugify = (s: string) =>
  s
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'x';

/** Parses JSON or YAML text without checking what kind of document it is. */
export function parseText(text: string): any {
  const trimmed = text.trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[') ? JSON.parse(trimmed) : YAML.parse(trimmed);
}

export function parseSpec(text: string): any {
  if (!text.trim()) throw new Error('The document is empty.');
  let doc: any;
  try {
    doc = parseText(text);
  } catch (err) {
    throw new Error(`Could not parse the document as JSON or YAML: ${(err as Error).message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error('This does not look like an OpenAPI document.');
  }
  if (doc.swagger) {
    if (!String(doc.swagger).startsWith('2')) {
      throw new Error(`Swagger ${doc.swagger} documents are not supported. Kagger reads Swagger 2.0 and OpenAPI 3.x.`);
    }
    return convertSwagger2(doc);
  }
  if (typeof doc.openapi !== 'string') {
    throw new Error('Missing the "openapi" (or "swagger") version field, so this does not look like an OpenAPI document.');
  }
  return doc;
}

/**
 * Replaces every local `$ref` with the object it points to. Each target is
 * resolved once and shared, so output size stays linear; a reference back into
 * a target that is still being resolved becomes a small "circular" marker.
 */
function dereference(doc: any): any {
  const cache = new Map<string, any>();
  const inProgress = new Set<string>();

  const lookup = (ref: string) => {
    let cur = doc;
    for (const raw of ref.slice(2).split('/')) {
      if (cur == null || typeof cur !== 'object') return undefined;
      const key = decodeURIComponent(raw).replace(/~1/g, '/').replace(/~0/g, '~');
      cur = cur[key];
    }
    return cur;
  };

  const resolve = (node: any): any => {
    if (Array.isArray(node)) return node.map(resolve);
    if (!node || typeof node !== 'object') return node;

    if (typeof node.$ref === 'string') {
      const ref: string = node.$ref;
      const name = decodeURIComponent(ref.split('/').pop() ?? ref);
      const { $ref: _ref, ...siblings } = node;
      void _ref;
      const withSiblings = (target: any) =>
        Object.keys(siblings).length && target && typeof target === 'object' && !Array.isArray(target)
          ? { ...target, ...resolve(siblings) }
          : target;

      if (!ref.startsWith('#/')) return { [REF_NAME]: name, description: `External reference: ${ref}` };
      if (cache.has(ref)) return withSiblings(cache.get(ref));
      if (inProgress.has(ref)) return { [REF_NAME]: name, [CIRCULAR]: true };

      const target = lookup(ref);
      if (target === undefined) return { [REF_NAME]: name, description: `Unresolved reference: ${ref}` };

      inProgress.add(ref);
      const resolved = resolve(target);
      inProgress.delete(ref);
      const named =
        resolved && typeof resolved === 'object' && !Array.isArray(resolved)
          ? { ...resolved, [REF_NAME]: name }
          : resolved;
      cache.set(ref, named);
      return withSiblings(named);
    }

    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(node)) out[k] = resolve(v);
    return out;
  };

  return resolve(doc);
}

function toMedia(content: any): Media[] {
  if (!content || typeof content !== 'object') return [];
  return Object.entries<any>(content).map(([contentType, media]) => {
    let example = media?.example;
    if (example === undefined && media?.examples && typeof media.examples === 'object') {
      const first: any = Object.values(media.examples)[0];
      example = first?.value;
    }
    return { contentType, schema: media?.schema, example };
  });
}

function toParams(list: any): Param[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => p && typeof p.name === 'string' && typeof p.in === 'string')
    .map((p) => ({
      name: p.name,
      in: p.in,
      required: p.in === 'path' ? true : Boolean(p.required),
      description: p.description,
      deprecated: p.deprecated,
      schema: p.schema ?? (p.content ? toMedia(p.content)[0]?.schema : undefined),
      example: p.example,
    }));
}

function resolveServers(doc: any, baseUrl: string): Server[] {
  const list: any[] = Array.isArray(doc.servers) && doc.servers.length ? doc.servers : [{ url: '/' }];
  return list.map((s) => {
    const raw = String(s?.url ?? '/').replace(/\{([^}]+)\}/g, (m, key) => s?.variables?.[key]?.default ?? m);
    let url = raw;
    try {
      url = new URL(raw, baseUrl).toString();
    } catch {
      /* keep the raw value */
    }
    return { url: url.replace(/\/+$/, ''), description: s?.description };
  });
}

export function buildModel(rawDoc: any, baseUrl: string): ApiModel {
  const doc = dereference(rawDoc);
  const defaultSecurity: any[] = Array.isArray(doc.security) ? doc.security : [];
  const toSecurity = (sec: any[]): string[][] =>
    sec.filter((req) => req && typeof req === 'object').map((req) => Object.keys(req)).filter((keys) => keys.length);

  const operations: Operation[] = [];
  const usedIds = new Set<string>();

  for (const [path, item] of Object.entries<any>(doc.paths ?? {})) {
    if (!item || typeof item !== 'object') continue;
    const shared = toParams(item.parameters);
    for (const method of METHODS) {
      const op = item[method];
      if (!op || typeof op !== 'object') continue;

      const own = toParams(op.parameters);
      const parameters = [
        ...shared.filter((s) => !own.some((o) => o.name === s.name && o.in === s.in)),
        ...own,
      ];

      let id = slugify(op.operationId ?? `${method}-${path}`);
      while (usedIds.has(id)) id += '-2';
      usedIds.add(id);

      operations.push({
        id,
        method,
        path,
        operationId: op.operationId,
        summary: op.summary,
        description: op.description,
        tags: Array.isArray(op.tags) && op.tags.length ? op.tags.map(String) : ['General'],
        deprecated: Boolean(op.deprecated),
        parameters,
        requestBody: op.requestBody
          ? {
              required: Boolean(op.requestBody.required),
              description: op.requestBody.description,
              content: toMedia(op.requestBody.content),
            }
          : undefined,
        responses: Object.entries<any>(op.responses ?? {}).map(([status, r]) => ({
          status,
          description: r?.description,
          content: toMedia(r?.content),
        })),
        security: toSecurity(Array.isArray(op.security) ? op.security : defaultSecurity),
      });
    }
  }

  // Declared tags keep their order; undeclared ones follow in order of first use.
  const groups = new Map<string, TagGroup>();
  for (const tag of Array.isArray(doc.tags) ? doc.tags : []) {
    if (tag?.name) {
      groups.set(tag.name, { name: tag.name, slug: slugify(tag.name), description: tag.description, operations: [] });
    }
  }
  for (const op of operations) {
    const tag = op.tags[0];
    if (!groups.has(tag)) groups.set(tag, { name: tag, slug: slugify(tag), operations: [] });
    groups.get(tag)!.operations.push(op);
  }

  const schemes = doc.components?.securitySchemes ?? {};
  return {
    title: doc.info?.title ?? 'Untitled API',
    version: String(doc.info?.version ?? ''),
    description: doc.info?.description,
    specVersion: typeof doc['x-kagger-source'] === 'string' ? doc['x-kagger-source'] : `OpenAPI ${doc.openapi}`,
    servers: resolveServers(doc, baseUrl),
    groups: [...groups.values()].filter((g) => g.operations.length),
    operations,
    securitySchemes: Object.entries<any>(schemes).map(([key, s]) => ({
      key,
      type: s?.type ?? 'unknown',
      scheme: typeof s?.scheme === 'string' ? s.scheme.toLowerCase() : undefined,
      in: s?.in,
      name: s?.name,
      description: s?.description,
    })),
  };
}

/**
 * Parses a spec and loads any documents it references in other files or at
 * other URLs, resolved relative to `baseUrl`.
 */
export async function loadModel(
  text: string,
  baseUrl: string,
  fetchText: (url: string) => Promise<string> = fetchSpec,
): Promise<ApiModel> {
  const doc = parseSpec(text);
  await bundleExternalRefs(doc, baseUrl, { fetchText, parse: parseText });
  return buildModel(doc, baseUrl);
}

export async function fetchSpec(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error(
      `Could not reach ${url}. The server may be down, or it may not allow cross-origin requests (CORS) from this page.`,
    );
  }
  if (!res.ok) throw new Error(`Loading ${url} failed with ${res.status} ${res.statusText}.`);
  return res.text();
}
