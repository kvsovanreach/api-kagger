import YAML from 'yaml';
import { bundleExternalRefs } from '../../shared/external-refs.mjs';
import type { OAuthFlow, OAuthFlowKind } from './oauth';
import { convertAsyncApi, convertGraphQL } from './formats';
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

export interface NamedExample {
  name: string;
  summary?: string;
  description?: string;
  value: unknown;
}

export interface Media {
  contentType: string;
  schema?: Schema;
  /** The single example, or the first named one. */
  example?: unknown;
  /** Named examples (`examples` in the spec); empty when there are none. */
  examples: NamedExample[];
}

export interface Callback {
  name: string;
  /** Runtime expression for the URL the API calls, e.g. `{$request.body#/callbackUrl}`. */
  expression: string;
  method: HttpMethod;
  summary?: string;
  description?: string;
  requestBody?: RequestBody;
  responses: ResponseDef[];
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
  /** OAuth 2 flows the scheme offers; empty for other scheme types. */
  flows: OAuthFlow[];
  /** For OpenID Connect schemes: where the provider publishes its endpoints. */
  openIdConnectUrl?: string;
  /**
   * Set for schemes signed with AWS Signature V4 (`x-amazon-apigateway-authtype:
   * awsSigv4`, or `x-kagger-sigv4`). Region and service may be given; otherwise
   * they are read from the server's host name.
   */
  aws?: { region?: string; service?: string };
  /**
   * Set for schemes where a system proves itself with a private key instead of a secret:
   * `signature` signs every request (HTTP Message Signatures, RFC 9421); `dpop` uses a
   * short-lived token asked for with the key and sent with a proof per request (RFC 9449).
   * Recognised from `x-kagger-key-pair`, from an `apiKey` in the `Signature` header, or from
   * `http` with the scheme `DPoP`.
   */
  keyPair?: {
    kind: 'signature' | 'dpop';
    /** `dpop`: where the token is asked for; a path is taken on the selected server. */
    tokenUrl?: string;
    /** `dpop`: scopes to ask for. */
    scope?: string;
    /** `signature`: seconds a signature is valid for. */
    validFor?: number;
    /** `signature`: more headers to sign, besides the method, the address and the body. */
    alsoSign?: string[];
  };
}

export interface Operation {
  id: string;
  /** A `webhook` is a request the API sends to you; it is documented but cannot be tried. */
  kind: 'operation' | 'webhook';
  method: HttpMethod;
  path: string;
  /** Shown instead of the HTTP method for formats that have no methods (`query`, `pub`, …). */
  verb?: string;
  /** Hand-written samples from the spec (`x-codeSamples`), typically calls through an SDK. */
  codeSamples: { label: string; lang: string; source: string }[];
  /** The path to call when it is not `path` (GraphQL operations all share one endpoint). */
  requestPath?: string;
  operationId?: string;
  summary?: string;
  description?: string;
  tags: string[];
  deprecated: boolean;
  parameters: Param[];
  requestBody?: RequestBody;
  responses: ResponseDef[];
  callbacks: Callback[];
  /** From `x-internal: true`: hidden unless the page is told to show internal endpoints. */
  internal: boolean;
  /** The operation's vendor extensions (`x-…` fields), as written; for plugins. */
  extensions: Record<string, unknown>;
  /** From `x-kagger-roles`: shown only to pages configured with one of these roles. Empty = everyone. */
  roles: string[];
  /** From `x-kagger-try-it: false`: documented, but not sendable from the console. */
  tryIt: boolean;
  /** Alternative requirements; each lists the scheme keys that must all be present. Empty = public. */
  security: string[][];
}

export interface TagGroup {
  name: string;
  slug: string;
  description?: string;
  operations: Operation[];
}

export interface ServerVariable {
  name: string;
  default: string;
  /** Allowed values, when the spec restricts them. */
  options?: string[];
  description?: string;
}

export interface Server {
  /** The URL with every variable at its default. Also identifies the server. */
  url: string;
  description?: string;
  /** The URL as written in the spec, with `{variables}` in place. */
  template: string;
  variables: ServerVariable[];
  /** What a relative `template` is resolved against. */
  baseUrl: string;
}

/** A server's URL with the given variable values (defaults for the rest). */
export function serverUrl(server: Server, values: Record<string, string> = {}): string {
  const raw = server.template.replace(/\{([^}]+)\}/g, (match, name) => {
    const variable = server.variables.find((v) => v.name === name);
    const value = values[name]?.trim() || variable?.default;
    return value ?? match;
  });
  try {
    return new URL(raw, server.baseUrl).toString().replace(/\/+$/, '');
  } catch {
    return raw.replace(/\/+$/, '');
  }
}

/** A server that is just a URL, with nothing to fill in. */
export function plainServer(url: string, description?: string): Server {
  return { url, description, template: url, variables: [], baseUrl: url };
}

/** A named schema from `components.schemas`. */
export interface SchemaEntry {
  name: string;
  slug: string;
  schema: Schema;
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
  schemas: SchemaEntry[];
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
  // Other formats are converted to the OpenAPI shape first.
  if (typeof doc.asyncapi === 'string') return convertAsyncApi(doc);
  if (doc.__schema || doc.data?.__schema) return convertGraphQL(doc, typeof doc.endpoint === 'string' ? doc.endpoint : undefined);
  if (doc.swagger) {
    if (!String(doc.swagger).startsWith('2')) {
      throw new Error(`Swagger ${doc.swagger} documents are not supported. Kagger reads Swagger 2.0 and OpenAPI 3.x.`);
    }
    return convertSwagger2(doc);
  }
  if (typeof doc.openapi !== 'string') {
    throw new Error('This is not an OpenAPI, Swagger 2.0 or AsyncAPI document, nor a GraphQL introspection result.');
  }
  return doc;
}

/**
 * Replaces every local `$ref` with the object it points to. Each target is
 * resolved once and shared, so output size stays linear; a reference back into
 * a target that is still being resolved becomes a small "circular" marker.
 */
/** How many references deep a schema is expanded in place; see `dereference`. */
const MAX_REF_DEPTH = 120;

/** How a scheme uses a key pair, if it does; see `SecurityScheme.keyPair`. */
function keyPairOf(scheme: any, doc: any): SecurityScheme['keyPair'] {
  const said = scheme?.['x-kagger-key-pair'];
  const settings = said && typeof said === 'object' ? said : {};
  const named = typeof said === 'string' ? said : settings.kind;
  const type = String(scheme?.type ?? '').toLowerCase();
  const kind =
    named === 'signature' || named === 'dpop'
      ? named
      : type === 'apikey' && String(scheme?.in).toLowerCase() === 'header' && /^signature(-input)?$/i.test(String(scheme?.name))
        ? 'signature'
        : type === 'http' && String(scheme?.scheme).toLowerCase() === 'dpop'
          ? 'dpop'
          : null;
  if (!kind) return undefined;
  if (kind === 'signature') {
    return { kind, validFor: typeof settings.validFor === 'number' ? settings.validFor : undefined, alsoSign: Array.isArray(settings.alsoSign) ? settings.alsoSign.map(String) : undefined };
  }
  // The token endpoint: as the spec says, or the path of the spec that looks like one.
  const paths = Object.keys(doc?.paths ?? {});
  const guessed = paths.find((path) => /\/oauth2?\/token$/i.test(path)) ?? paths.find((path) => /\/token$/i.test(path));
  return { kind, tokenUrl: typeof settings.tokenUrl === 'string' ? settings.tokenUrl : guessed, scope: typeof settings.scope === 'string' ? settings.scope : undefined };
}

function dereference(doc: any): any {
  const cache = new Map<string, any>();
  const inProgress = new Set<string>();

  const lookup = (ref: string) => {
    let cur = doc;
    for (const raw of ref.slice(2).split('/')) {
      if (cur == null || typeof cur !== 'object') return undefined;
      const key = decodeURIComponent(raw).replace(/~1/g, '/').replace(/~0/g, '~');
      // Own properties only: a pointer must not wander into Object.prototype.
      cur = Object.prototype.hasOwnProperty.call(cur, key) ? cur[key] : undefined;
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
      // A very long chain of references (A → B → C → …) would otherwise be followed one call
      // inside another until the call stack runs out. Past this depth the reference is left as a
      // pointer to the named schema, which still has its own section and is resolved in full there.
      if (inProgress.size >= MAX_REF_DEPTH) return { [REF_NAME]: name, [CIRCULAR]: true };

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
    const examples: NamedExample[] = [];
    if (media?.examples && typeof media.examples === 'object' && !Array.isArray(media.examples)) {
      for (const [name, ex] of Object.entries<any>(media.examples)) {
        // `externalValue` examples live at another URL and are not fetched.
        if (ex && typeof ex === 'object' && 'value' in ex) {
          examples.push({ name, summary: ex.summary, description: ex.description, value: ex.value });
        }
      }
    }
    return { contentType, schema: media?.schema, example: media?.example ?? examples[0]?.value, examples };
  });
}

function toRequestBody(body: any): RequestBody | undefined {
  if (!body || typeof body !== 'object') return undefined;
  return { required: Boolean(body.required), description: body.description, content: toMedia(body.content) };
}

function toResponses(responses: any): ResponseDef[] {
  return Object.entries<any>(responses ?? {}).map(([status, r]) => ({
    status,
    description: r?.description,
    content: toMedia(r?.content),
  }));
}

/** Callbacks are requests the API sends back to a URL the caller supplied. */
function toCallbacks(callbacks: any): Callback[] {
  const out: Callback[] = [];
  for (const [name, expressions] of Object.entries<any>(callbacks ?? {})) {
    if (!expressions || typeof expressions !== 'object') continue;
    for (const [expression, item] of Object.entries<any>(expressions)) {
      if (!item || typeof item !== 'object') continue;
      for (const method of METHODS) {
        const op = item[method];
        if (!op || typeof op !== 'object') continue;
        out.push({
          name,
          expression,
          method,
          summary: op.summary,
          description: op.description,
          requestBody: toRequestBody(op.requestBody),
          responses: toResponses(op.responses),
        });
      }
    }
  }
  return out;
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
    const template = String(s?.url ?? '/');
    const declared: Record<string, any> = s?.variables && typeof s.variables === 'object' ? s.variables : {};
    // Only variables that actually appear in the URL are worth asking for.
    const variables: ServerVariable[] = [...template.matchAll(/\{([^}]+)\}/g)]
      .map((m) => m[1])
      .filter((name, i, all) => all.indexOf(name) === i && declared[name])
      .map((name) => ({
        name,
        default: String(declared[name].default ?? ''),
        options: Array.isArray(declared[name].enum) ? declared[name].enum.map(String) : undefined,
        description: declared[name].description,
      }));
    const server: Server = { url: '', description: s?.description, template, variables, baseUrl };
    server.url = serverUrl(server);
    return server;
  });
}

export function buildModel(rawDoc: any, baseUrl: string): ApiModel {
  const doc = dereference(rawDoc);
  const defaultSecurity: any[] = Array.isArray(doc.security) ? doc.security : [];
  const toSecurity = (sec: any[]): string[][] =>
    sec.filter((req) => req && typeof req === 'object').map((req) => Object.keys(req)).filter((keys) => keys.length);

  const operations: Operation[] = [];
  const usedIds = new Set<string>();
  const uniqueId = (wanted: string) => {
    let id = slugify(wanted);
    while (usedIds.has(id)) id += '-2';
    usedIds.add(id);
    return id;
  };

  const readItem = (path: string, item: any, kind: Operation['kind']) => {
    if (!item || typeof item !== 'object') return;
    const shared = toParams(item.parameters);
    for (const method of METHODS) {
      const op = item[method];
      if (!op || typeof op !== 'object') continue;
      const own = toParams(op.parameters);
      const parameters = [...shared.filter((s) => !own.some((o) => o.name === s.name && o.in === s.in)), ...own];
      const fallbackTag = kind === 'webhook' ? 'Webhooks' : 'General';
      operations.push({
        id: uniqueId(op.operationId ?? `${kind === 'webhook' ? 'webhook-' : ''}${method}-${path}`),
        kind,
        method,
        path,
        verb: typeof op['x-kagger-verb'] === 'string' ? op['x-kagger-verb'] : undefined,
        requestPath: typeof op['x-kagger-request-path'] === 'string' ? op['x-kagger-request-path'] : undefined,
        codeSamples: (Array.isArray(op['x-codeSamples'] ?? op['x-code-samples']) ? (op['x-codeSamples'] ?? op['x-code-samples']) : [])
          .filter((sample: any) => sample && typeof sample.source === 'string')
          .map((sample: any) => ({ lang: String(sample.lang ?? ''), label: String(sample.label ?? sample.lang ?? 'Sample'), source: sample.source })),
        operationId: op.operationId,
        summary: op.summary,
        description: op.description,
        tags: Array.isArray(op.tags) && op.tags.length ? op.tags.map(String) : [fallbackTag],
        deprecated: Boolean(op.deprecated),
        parameters,
        requestBody: toRequestBody(op.requestBody),
        responses: toResponses(op.responses),
        callbacks: toCallbacks(op.callbacks),
        internal: op['x-internal'] === true || item['x-internal'] === true,
        extensions: Object.fromEntries(Object.entries(op).filter(([key]) => key.startsWith('x-'))),
        roles: (Array.isArray(op['x-kagger-roles']) ? op['x-kagger-roles'] : Array.isArray(item['x-kagger-roles']) ? item['x-kagger-roles'] : []).map(String),
        tryIt: op['x-kagger-try-it'] !== false,
        // Webhooks are sent by the API, so the caller's credentials do not apply.
        security: kind === 'webhook' ? [] : toSecurity(Array.isArray(op.security) ? op.security : defaultSecurity),
      });
    }
  };

  for (const [path, item] of Object.entries<any>(doc.paths ?? {})) readItem(path, item, 'operation');
  for (const [name, item] of Object.entries<any>(doc.webhooks ?? {})) readItem(name, item, 'webhook');

  // Declared tags keep their order; undeclared ones follow in order of first use.
  const groups = new Map<string, TagGroup>();
  for (const tag of Array.isArray(doc.tags) ? doc.tags : []) {
    if (tag?.name) {
      groups.set(tag.name, { name: tag.name, slug: slugify(tag.name), description: tag.description, operations: [] });
    }
  }
  // Webhooks get a group of their own, after the endpoints.
  for (const op of [...operations.filter((o) => o.kind === 'operation'), ...operations.filter((o) => o.kind === 'webhook')]) {
    // Things that are not called over HTTP get a group named for what they are.
    const tag = op.kind !== 'webhook' ? op.tags[0] : op.verb === 'pub' || op.verb === 'sub' ? 'Channels' : op.verb === 'subscription' ? 'Subscriptions' : 'Webhooks';
    if (!groups.has(tag)) {
      groups.set(tag, {
        name: tag,
        slug: slugify(tag),
        description: GROUP_NOTES[tag as keyof typeof GROUP_NOTES] && op.kind === 'webhook' ? GROUP_NOTES[tag as keyof typeof GROUP_NOTES] : undefined,
        operations: [],
      });
    }
    groups.get(tag)!.operations.push(op);
  }

  const schemaSlugs = new Set<string>();
  const schemas: SchemaEntry[] = Object.entries<any>(doc.components?.schemas ?? {})
    .filter(([, schema]) => schema && typeof schema === 'object')
    .map(([name, schema]) => {
      let slug = slugify(name);
      while (schemaSlugs.has(slug)) slug += '-2';
      schemaSlugs.add(slug);
      return { name, slug, schema };
    });

  const schemes = doc.components?.securitySchemes ?? {};
  return {
    title: doc.info?.title ?? 'Untitled API',
    version: String(doc.info?.version ?? ''),
    description: doc.info?.description,
    specVersion: typeof doc['x-kagger-source'] === 'string' ? doc['x-kagger-source'] : `OpenAPI ${doc.openapi}`,
    servers: resolveServers(doc, baseUrl),
    groups: [...groups.values()].filter((g) => g.operations.length),
    operations,
    schemas,
    securitySchemes: Object.entries<any>(schemes).map(([key, s]) => ({
      key,
      type: s?.type ?? 'unknown',
      scheme: typeof s?.scheme === 'string' ? s.scheme.toLowerCase() : undefined,
      in: s?.in,
      name: s?.name,
      description: s?.description,
      flows: toFlows(s, baseUrl),
      aws:
        s?.['x-amazon-apigateway-authtype'] === 'awsSigv4' || s?.['x-kagger-sigv4']
          ? { region: s?.['x-kagger-sigv4']?.region, service: s?.['x-kagger-sigv4']?.service }
          : undefined,
      openIdConnectUrl: s?.type === 'openIdConnect' && typeof s.openIdConnectUrl === 'string' ? absoluteUrl(s.openIdConnectUrl, baseUrl) : undefined,
      keyPair: keyPairOf(s, doc),
    })),
  };
}

function absoluteUrl(url: string, baseUrl: string): string {
  try {
    return new URL(url, baseUrl).toString();
  } catch {
    return url;
  }
}

const GROUP_NOTES = {
  Webhooks: 'Requests this API sends to your server when something happens.',
  Channels: 'Messages exchanged over this API\'s channels.',
  Subscriptions: 'Live updates, delivered over a socket rather than as a response.',
};

const FLOW_KINDS: OAuthFlowKind[] = ['authorizationCode', 'clientCredentials', 'password', 'implicit', 'deviceCode'];
/** The device flow is called `deviceAuthorization` in the spec (OpenAPI 3.2). */
const FLOW_SPEC_NAME: Partial<Record<OAuthFlowKind, string>> = { deviceCode: 'deviceAuthorization' };

function toFlows(scheme: any, baseUrl: string): OAuthFlow[] {
  if (scheme?.type !== 'oauth2' || !scheme.flows || typeof scheme.flows !== 'object') return [];
  const absolute = (url: unknown) => {
    if (typeof url !== 'string' || !url) return undefined;
    try {
      return new URL(url, baseUrl).toString();
    } catch {
      return url;
    }
  };
  const specName = (kind: OAuthFlowKind) => FLOW_SPEC_NAME[kind] ?? kind;
  return FLOW_KINDS.filter((kind) => scheme.flows[specName(kind)] && typeof scheme.flows[specName(kind)] === 'object').map((kind) => {
    const flow = scheme.flows[specName(kind)];
    return {
      kind,
      authorizationUrl: absolute(flow.authorizationUrl),
      tokenUrl: absolute(flow.tokenUrl),
      deviceAuthorizationUrl: absolute(flow.deviceAuthorizationUrl),
      scopes: Object.entries<any>(flow.scopes ?? {}).map(([name, description]) => ({ name, description: String(description ?? '') })),
    };
  });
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
  return (await loadDocument(text, baseUrl, fetchText)).model;
}

/**
 * Leaves out the endpoints a page should not show: internal ones, and ones
 * restricted to roles the page was not given. Presentation only.
 */
export function restrictModel(model: ApiModel, access: { roles?: string[]; showInternal?: boolean }): ApiModel {
  const visible = (op: Operation) => (access.showInternal || !op.internal) && (!op.roles.length || op.roles.some((role) => access.roles?.includes(role)));
  if (model.operations.every(visible)) return model;
  return {
    ...model,
    operations: model.operations.filter(visible),
    groups: model.groups.map((g) => ({ ...g, operations: g.operations.filter(visible) })).filter((g) => g.operations.length),
  };
}

/** Like `loadModel`, but also returns the parsed document it was built from. */
export async function loadDocument(
  text: string,
  baseUrl: string,
  fetchText: (url: string) => Promise<string> = fetchSpec,
): Promise<{ model: ApiModel; doc: any }> {
  const doc = parseSpec(text);
  await bundleExternalRefs(doc, baseUrl, { fetchText, parse: parseText });
  return { model: buildModel(doc, baseUrl), doc };
}

/** Why a spec could not be loaded, with the HTTP status when the server answered. */
export class SpecLoadError extends Error {
  constructor(
    message: string,
    readonly url: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'SpecLoadError';
  }
}

export async function fetchSpec(url: string, init?: { headers?: Record<string, string>; credentials?: RequestCredentials }): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new SpecLoadError(`Could not reach ${url}. The server may be down, or it may not allow cross-origin requests (CORS) from this page.`, url);
  }
  if (res.status === 401 || res.status === 403) throw new SpecLoadError(`You are not allowed to load ${url} (${res.status}). Sign in, or ask for access.`, url, res.status);
  if (!res.ok) throw new SpecLoadError(`Loading ${url} failed with ${res.status} ${res.statusText}.`, url, res.status);
  return res.text();
}
