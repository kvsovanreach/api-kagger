/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Converters for API descriptions that are not OpenAPI. Each turns its format
 * into the OpenAPI-shaped document the rest of Kagger reads, using two
 * extension fields on an operation:
 *
 * - `x-kagger-verb`: the word to show where an HTTP method would be
 *   (`QUERY`, `PUB`, …);
 * - `x-kagger-request-path`: the path to actually call, when it differs from
 *   the key the operation is listed under.
 */

/* ───────── AsyncAPI (2.x and 3.x) ───────── */

const refName = (ref: unknown) => (typeof ref === 'string' ? ref.split('/').pop()! : '');

/** Rewrites AsyncAPI component references to where the converted document keeps them. */
function moveRefs(node: any): any {
  if (Array.isArray(node)) return node.map(moveRefs);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries<any>(node)) {
    out[key] = key === '$ref' && typeof value === 'string' ? value.replace('#/components/messages/', '#/components/x-messages/') : moveRefs(value);
  }
  return out;
}

export function convertAsyncApi(doc: any): any {
  const lookup = (ref: string) => ref.slice(2).split('/').reduce((cur: any, key) => cur?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], doc);
  const resolve = (node: any) => (node?.$ref ? (lookup(node.$ref) ?? {}) : (node ?? {}));
  const webhooks: Record<string, any> = {};

  /** One entry per message an application can send or receive on a channel. */
  const add = (channelName: string, action: 'send' | 'receive', operation: any, messages: any[], channel: any) => {
    const verb = action === 'send' ? 'pub' : 'sub';
    const payloads = messages.map(resolve).filter((m) => m && typeof m === 'object');
    const first = payloads[0] ?? {};
    const schema = payloads.length > 1 ? { oneOf: payloads.map((m) => moveRefs(m.payload ?? {})) } : moveRefs(first.payload ?? undefined);
    const examples = (first.examples ?? []).filter((e: any) => e?.payload !== undefined);
    const key = `${channelName}${webhooks[channelName] ? ` (${action})` : ''}`;
    webhooks[key] = {
      post: {
        'x-kagger-verb': verb,
        // The channel's own address, which the entry's key may have a suffix after.
        'x-kagger-request-path': channelName,
        operationId: operation.operationId,
        summary: operation.summary ?? operation.title ?? first.title ?? first.summary ?? `${action === 'send' ? 'Publish to' : 'Subscribe to'} ${channelName}`,
        description: [operation.description, channel?.description, first.description].filter(Boolean).join('\n\n') || undefined,
        tags: (operation.tags ?? channel?.tags ?? []).map((t: any) => t?.name).filter(Boolean),
        requestBody: schema ? { content: { [first.contentType ?? doc.defaultContentType ?? 'application/json']: { schema, ...(examples[0] ? { example: examples[0].payload } : {}) } } } : undefined,
        responses: {},
      },
    };
  };

  if (String(doc.asyncapi).startsWith('3')) {
    for (const [id, raw] of Object.entries<any>(doc.operations ?? {})) {
      const operation = resolve(raw);
      const channelRef = operation.channel?.$ref;
      const channel = resolve(operation.channel);
      const name = channel.address ?? refName(channelRef) ?? id;
      const messages = operation.messages?.length ? operation.messages : Object.values(channel.messages ?? {});
      add(name, operation.action === 'receive' ? 'receive' : 'send', { ...operation, operationId: id }, messages, channel);
    }
  } else {
    for (const [name, rawChannel] of Object.entries<any>(doc.channels ?? {})) {
      const channel = resolve(rawChannel);
      // In AsyncAPI 2, "publish" is what clients may send and "subscribe" what they may receive.
      for (const [field, action] of [['publish', 'send'], ['subscribe', 'receive']] as const) {
        const operation = channel[field];
        if (!operation) continue;
        const message = operation.message ?? {};
        add(name, action, operation, message.oneOf ?? [message], channel);
      }
    }
  }

  const servers = Object.entries<any>(doc.servers ?? {}).map(([name, server]) => {
    const s = resolve(server);
    const host = s.host ? `${s.protocol}://${s.host}${s.pathname ?? ''}` : String(s.url ?? '').includes('://') ? s.url : `${s.protocol}://${s.url}`;
    return { url: host, description: s.description ?? name };
  });

  return {
    openapi: '3.1.0',
    'x-kagger-source': `AsyncAPI ${doc.asyncapi}`,
    info: doc.info ?? {},
    servers,
    paths: {},
    webhooks,
    components: { schemas: moveRefs(doc.components?.schemas ?? {}), 'x-messages': moveRefs(doc.components?.messages ?? {}) },
  };
}

/* ───────── GraphQL (an introspection result) ───────── */

/** The introspection query Kagger sends to a GraphQL endpoint. */
export const INTROSPECTION_QUERY = `query KaggerIntrospection { __schema { queryType { name } mutationType { name } subscriptionType { name }
  types { kind name description
    fields(includeDeprecated: true) { name description isDeprecated deprecationReason args { name description defaultValue type { ...T } } type { ...T } }
    inputFields { name description defaultValue type { ...T } }
    enumValues(includeDeprecated: true) { name description }
    possibleTypes { name } } } }
fragment T on __Type { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } } } } }`;

const SCALARS: Record<string, any> = { String: { type: 'string' }, ID: { type: 'string' }, Int: { type: 'integer' }, Float: { type: 'number' }, Boolean: { type: 'boolean' } };

/** `[String!]!` for a type reference. */
function typeText(t: any): string {
  if (!t) return 'Unknown';
  if (t.kind === 'NON_NULL') return `${typeText(t.ofType)}!`;
  if (t.kind === 'LIST') return `[${typeText(t.ofType)}]`;
  return t.name;
}
const namedType = (t: any): any => (t?.ofType ? namedType(t.ofType) : t);
const isRequired = (t: any) => t?.kind === 'NON_NULL';

function toSchema(t: any): any {
  if (!t) return {};
  if (t.kind === 'NON_NULL') return toSchema(t.ofType);
  if (t.kind === 'LIST') return { type: 'array', items: toSchema(t.ofType) };
  return SCALARS[t.name] ?? (t.kind === 'SCALAR' ? { type: 'string', description: `Custom scalar ${t.name}.` } : { $ref: `#/components/schemas/${t.name}` });
}

export function convertGraphQL(input: any, endpoint = '/graphql'): any {
  const schema = input?.data?.__schema ?? input?.__schema;
  if (!schema) throw new Error('That is not a GraphQL introspection result (no __schema).');
  const types = new Map<string, any>((schema.types ?? []).map((t: any) => [t.name, t]));
  const roots = { query: schema.queryType?.name, mutation: schema.mutationType?.name, subscription: schema.subscriptionType?.name };
  const rootNames = new Set(Object.values(roots).filter(Boolean));

  const schemas: Record<string, any> = {};
  for (const type of types.values()) {
    if (type.name.startsWith('__') || rootNames.has(type.name) || SCALARS[type.name] || type.kind === 'SCALAR') continue;
    if (type.kind === 'ENUM') schemas[type.name] = { type: 'string', description: type.description ?? undefined, enum: (type.enumValues ?? []).map((v: any) => v.name) };
    else if (type.kind === 'UNION' || type.kind === 'INTERFACE') {
      schemas[type.name] = { description: type.description ?? undefined, oneOf: (type.possibleTypes ?? []).map((p: any) => ({ $ref: `#/components/schemas/${p.name}` })) };
    } else {
      const fields: any[] = type.fields ?? type.inputFields ?? [];
      schemas[type.name] = {
        type: 'object',
        description: type.description ?? undefined,
        required: fields.filter((f) => isRequired(f.type)).map((f) => f.name),
        properties: Object.fromEntries(fields.map((f) => [f.name, { ...toSchema(f.type), ...(f.description ? { description: f.description } : {}), ...(f.isDeprecated ? { deprecated: true } : {}) }])),
      };
      if (!schemas[type.name].required.length) delete schemas[type.name].required;
    }
  }

  /** `{ id name owner { id name } }`: scalar fields, and one level of nested objects. */
  const selection = (t: any, depth: number): string => {
    const type = types.get(namedType(t)?.name);
    if (!type || !['OBJECT', 'INTERFACE', 'UNION'].includes(type.kind)) return '';
    const source = type.kind === 'UNION' ? types.get(type.possibleTypes?.[0]?.name) : type;
    const parts: string[] = [];
    for (const field of source?.fields ?? []) {
      if ((field.args ?? []).some((a: any) => isRequired(a.type))) continue;
      const inner = types.get(namedType(field.type)?.name);
      if (!inner || ['SCALAR', 'ENUM'].includes(inner.kind)) parts.push(field.name);
      else if (depth > 0) {
        const nested = selection(field.type, depth - 1);
        if (nested) parts.push(`${field.name} ${nested}`);
      }
      if (parts.length >= 12) break;
    }
    return parts.length ? `{ ${parts.join(' ')} }` : '{ __typename }';
  };
  const sample = (t: any): any => {
    if (!t) return null;
    if (t.kind === 'NON_NULL') return sample(t.ofType);
    if (t.kind === 'LIST') return [sample(t.ofType)];
    const named = types.get(t.name);
    if (named?.kind === 'ENUM') return named.enumValues?.[0]?.name ?? null;
    if (named?.kind === 'INPUT_OBJECT') return Object.fromEntries((named.inputFields ?? []).filter((f: any) => isRequired(f.type)).map((f: any) => [f.name, sample(f.type)]));
    return { String: 'string', ID: 'id', Int: 0, Float: 0, Boolean: true }[t.name as string] ?? 'value';
  };

  const paths: Record<string, any> = {};
  const webhooks: Record<string, any> = {};
  const labels = { query: 'Queries', mutation: 'Mutations', subscription: 'Subscriptions' } as const;
  for (const kind of ['query', 'mutation', 'subscription'] as const) {
    const root = types.get(roots[kind] as string);
    for (const field of root?.fields ?? []) {
      const args: any[] = field.args ?? [];
      const declared = args.length ? `(${args.map((a) => `$${a.name}: ${typeText(a.type)}`).join(', ')})` : '';
      const passed = args.length ? `(${args.map((a) => `${a.name}: $${a.name}`).join(', ')})` : '';
      const fields = selection(field.type, 1);
      const query = `${kind} ${field.name}${declared} {\n  ${field.name}${passed}${fields ? ` ${fields}` : ''}\n}`;
      const variables = Object.fromEntries(args.filter((a) => isRequired(a.type)).map((a) => [a.name, sample(a.type)]));
      const operation = {
        'x-kagger-verb': kind,
        'x-kagger-request-path': '',
        operationId: `${kind}-${field.name}`,
        summary: field.name,
        description: [field.description, args.length ? `**Arguments**\n\n${args.map((a) => `- \`${a.name}: ${typeText(a.type)}\`${a.description ? ` — ${a.description}` : ''}`).join('\n')}` : '', `Returns \`${typeText(field.type)}\`.`].filter(Boolean).join('\n\n'),
        deprecated: Boolean(field.isDeprecated),
        tags: [labels[kind]],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', required: ['query'], properties: { query: { type: 'string', description: 'The GraphQL document.' }, variables: { type: 'object', description: 'Values for the variables the document declares.' } } },
              example: { query, ...(Object.keys(variables).length ? { variables } : {}) },
            },
          },
        },
        responses: {
          200: {
            description: 'The result. GraphQL reports failures in an `errors` array, usually still with status 200.',
            content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'object', properties: { [field.name]: toSchema(field.type) } }, errors: { type: 'array', items: { type: 'object', properties: { message: { type: 'string' } } } } } } } },
          },
        },
      };
      // Subscriptions run over a socket, so they are documented but cannot be sent from the console.
      // Listed under the field and its arguments, e.g. `campsite(id)`; the verb says which kind it is.
      const signature = `${field.name}${args.length ? `(${args.map((a) => a.name).join(', ')})` : ''}`;
      const target = kind === 'subscription' ? webhooks : paths;
      target[target[signature] ? `${kind} ${signature}` : signature] = { post: operation };
    }
  }

  return {
    openapi: '3.1.0',
    'x-kagger-source': 'GraphQL',
    info: { title: input?.info?.title ?? 'GraphQL API', version: input?.info?.version ?? '', description: input?.info?.description ?? schema.description ?? undefined },
    servers: [{ url: endpoint }],
    tags: [{ name: 'Queries', description: 'Read data.' }, { name: 'Mutations', description: 'Change data.' }],
    paths,
    webhooks,
    components: { schemas },
  };
}
