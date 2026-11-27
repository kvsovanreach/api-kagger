/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Converts a Swagger 2.0 document into the OpenAPI 3.0 shape the rest of
 * Kagger reads. It covers what affects the rendered reference and the request
 * console: servers, parameters, bodies, form data, responses, examples,
 * security schemes and references.
 */

const REF_MOVES: [string, string][] = [
  ['#/definitions/', '#/components/schemas/'],
  ['#/parameters/', '#/components/parameters/'],
  ['#/responses/', '#/components/responses/'],
];

const SCHEMA_KEYS = [
  'type', 'format', 'items', 'enum', 'default', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum',
  'minLength', 'maxLength', 'pattern', 'minItems', 'maxItems', 'uniqueItems', 'multipleOf',
] as const;

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const;

/** Deep-copies a value, moving `$ref` targets to their OpenAPI 3 locations and fixing schema keywords. */
function migrate(node: any): any {
  if (Array.isArray(node)) return node.map(migrate);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries<any>(node)) {
    if (key === '$ref' && typeof value === 'string') {
      const move = REF_MOVES.find(([from]) => value.startsWith(from));
      out.$ref = move ? move[1] + value.slice(move[0].length) : value;
    } else if (key === 'x-nullable') {
      out.nullable = Boolean(value);
    } else if (key === 'discriminator' && typeof value === 'string') {
      out.discriminator = { propertyName: value };
    } else if (key === 'type' && value === 'file') {
      out.type = 'string';
      out.format = 'binary';
    } else {
      out[key] = migrate(value);
    }
  }
  return out;
}

function lookup(doc: any, ref: unknown): any {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return undefined;
  return ref
    .slice(2)
    .split('/')
    .reduce((cur: any, key) => cur?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], doc);
}

/** A non-body Swagger 2 parameter keeps its schema keywords inline; OpenAPI 3 nests them under `schema`. */
function convertParameter(p: any): any {
  const schema: Record<string, any> = {};
  for (const key of SCHEMA_KEYS) if (p[key] !== undefined) schema[key] = p[key];
  const out: Record<string, any> = {
    name: p.name,
    in: p.in,
    description: p.description,
    required: p.required,
    schema: migrate(schema),
  };
  if (p['x-example'] !== undefined) out.example = p['x-example'];
  if (p.type === 'array' && p.in === 'query') out.explode = p.collectionFormat === 'multi';
  for (const [key, value] of Object.entries(p)) if (key.startsWith('x-') && key !== 'x-example') out[key] = value;
  return out;
}

function convertResponse(r: any, produces: string[]): any {
  if (!r || typeof r !== 'object') return r;
  if (r.$ref) return migrate(r);
  const out: Record<string, any> = { description: r.description ?? '' };
  const examples: Record<string, any> = r.examples && typeof r.examples === 'object' ? r.examples : {};
  if (r.schema || Object.keys(examples).length) {
    const types = new Set([...(r.schema ? produces : []), ...Object.keys(examples)]);
    out.content = {};
    for (const type of types) {
      out.content[type] = {};
      if (r.schema) out.content[type].schema = migrate(r.schema);
      if (examples[type] !== undefined) out.content[type].example = examples[type];
    }
  }
  if (r.headers && typeof r.headers === 'object') {
    out.headers = Object.fromEntries(
      Object.entries<any>(r.headers).map(([name, h]) => {
        const { description, ...schema } = h ?? {};
        return [name, { description, schema: migrate(schema) }];
      }),
    );
  }
  return out;
}

function convertSecurityScheme(s: any): any {
  if (!s || typeof s !== 'object') return s;
  if (s.type === 'basic') return { type: 'http', scheme: 'basic', description: s.description };
  if (s.type === 'apiKey') return { type: 'apiKey', name: s.name, in: s.in, description: s.description };
  if (s.type === 'oauth2') {
    const flowName =
      { implicit: 'implicit', password: 'password', application: 'clientCredentials', accessCode: 'authorizationCode' }[
        s.flow as string
      ] ?? 'implicit';
    const flow: Record<string, any> = { scopes: s.scopes ?? {} };
    if (s.authorizationUrl) flow.authorizationUrl = s.authorizationUrl;
    if (s.tokenUrl) flow.tokenUrl = s.tokenUrl;
    return { type: 'oauth2', description: s.description, flows: { [flowName]: flow } };
  }
  return s;
}

function convertOperation(doc: any, op: any, pathParams: any[]): any {
  const consumes: string[] = op.consumes ?? doc.consumes ?? ['application/json'];
  const produces: string[] = op.produces ?? doc.produces ?? ['application/json'];
  const resolve = (p: any) => (p?.$ref ? (lookup(doc, p.$ref) ?? p) : p);

  // Operation parameters override path-level ones with the same name and location.
  const own: any[] = (op.parameters ?? []).map(resolve);
  const all: any[] = [
    ...pathParams.map(resolve).filter((p) => !own.some((o) => o?.name === p?.name && o?.in === p?.in)),
    ...own,
  ].filter((p) => p && typeof p === 'object');

  const { parameters: _parameters, consumes: _consumes, produces: _produces, schemes: _schemes, ...rest } = op;
  void _parameters, _consumes, _produces, _schemes;
  const out: Record<string, any> = migrate(rest);
  out.parameters = all.filter((p) => p.in !== 'body' && p.in !== 'formData').map(convertParameter);

  const body = all.find((p) => p.in === 'body');
  const form = all.filter((p) => p.in === 'formData');
  if (body) {
    const schema = migrate(body.schema ?? {});
    out.requestBody = {
      description: body.description,
      required: Boolean(body.required),
      content: Object.fromEntries(consumes.map((type) => [type, { schema }])),
    };
  } else if (form.length) {
    const properties: Record<string, any> = {};
    for (const p of form) {
      const converted = convertParameter(p);
      properties[p.name] = { ...converted.schema, description: p.description };
    }
    const hasFile = form.some((p) => p.type === 'file');
    const type =
      hasFile || consumes.includes('multipart/form-data') ? 'multipart/form-data' : 'application/x-www-form-urlencoded';
    const required = form.filter((p) => p.required).map((p) => p.name);
    out.requestBody = {
      required: required.length > 0,
      content: { [type]: { schema: { type: 'object', properties, ...(required.length ? { required } : {}) } } },
    };
  }

  out.responses = Object.fromEntries(
    Object.entries<any>(op.responses ?? {}).map(([status, r]) => [status, convertResponse(r, produces)]),
  );
  return out;
}

export function convertSwagger2(doc: any): any {
  const produces: string[] = doc.produces ?? ['application/json'];
  const basePath = typeof doc.basePath === 'string' ? doc.basePath.replace(/\/+$/, '') : '';
  const schemes: string[] = Array.isArray(doc.schemes) && doc.schemes.length ? doc.schemes : ['https'];
  const servers = doc.host
    ? schemes.map((scheme) => ({ url: `${scheme}://${doc.host}${basePath}` }))
    : [{ url: basePath || '/' }];

  const paths: Record<string, any> = {};
  for (const [path, item] of Object.entries<any>(doc.paths ?? {})) {
    if (!item || typeof item !== 'object') continue;
    const converted: Record<string, any> = {};
    for (const [key, value] of Object.entries<any>(item)) {
      if ((METHODS as readonly string[]).includes(key)) {
        converted[key] = convertOperation(doc, value, item.parameters ?? []);
      } else if (key !== 'parameters') {
        converted[key] = migrate(value);
      }
    }
    paths[path] = converted;
  }

  const sharedParams = Object.entries<any>(doc.parameters ?? {}).filter(
    ([, p]) => p && p.in !== 'body' && p.in !== 'formData',
  );

  const out: Record<string, any> = {
    openapi: '3.0.3',
    'x-kagger-source': `Swagger ${doc.swagger}`,
    info: doc.info ?? {},
    servers,
    paths,
    components: {
      schemas: migrate(doc.definitions ?? {}),
      parameters: Object.fromEntries(sharedParams.map(([name, p]) => [name, convertParameter(p)])),
      responses: Object.fromEntries(
        Object.entries<any>(doc.responses ?? {}).map(([name, r]) => [name, convertResponse(r, produces)]),
      ),
      securitySchemes: Object.fromEntries(
        Object.entries<any>(doc.securityDefinitions ?? {}).map(([name, s]) => [name, convertSecurityScheme(s)]),
      ),
    },
  };
  for (const key of ['tags', 'security', 'externalDocs'] as const) if (doc[key] !== undefined) out[key] = doc[key];
  return out;
}
