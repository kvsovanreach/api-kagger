// Writes tests/fixtures/filter-cases.json: documents, audiences and what the reference
// implementation (adapters/node/filter-spec.cjs) makes of them. Every other implementation of
// the filter (Python, Go) must produce exactly the same documents.
// Usage: node scripts/make-filter-cases.mjs [--check]
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { filterSpec } = createRequire(import.meta.url)('../adapters/node/filter-spec.cjs');
const file = fileURLToPath(new URL('../tests/fixtures/filter-cases.json', import.meta.url));
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema) => ({ content: { 'application/json': { schema } } });
const ok = { 200: { description: 'ok' } };

const shop = {
  openapi: '3.0.3',
  info: { title: 'Shop', version: '1' },
  tags: [{ name: 'Orders' }, { name: 'Admin' }, { name: 'Ops' }],
  'x-tagGroups': [{ name: 'Public', tags: ['Orders'] }, { name: 'Staff', tags: ['Admin', 'Ops'] }],
  paths: {
    '/orders': {
      get: { operationId: 'list', tags: ['Orders'], responses: { 200: { description: 'ok', ...json({ type: 'array', items: ref('Order') }) } } },
      post: { operationId: 'refund', tags: ['Orders', 'Admin'], 'x-kagger-roles': ['support'], requestBody: json(ref('Refund')), responses: { 200: { description: 'ok', ...json(ref('Order')) } } },
    },
    '/users/{id}': {
      parameters: [{ $ref: '#/components/parameters/UserId' }],
      delete: { operationId: 'purge', tags: ['Admin'], 'x-kagger-roles': ['admin'], responses: { 200: { description: 'ok', ...json(ref('AuditEntry')) }, 403: { $ref: '#/components/responses/Forbidden' } } },
    },
    '/debug/cache': { get: { operationId: 'debug', tags: ['Ops'], 'x-internal': true, responses: { 200: { description: 'ok', ...json(ref('CacheDump')) } } } },
    '/files/{name}': { get: { operationId: 'file', 'x-kagger-roles': [], responses: { 200: { description: 'ok', ...json(ref('A~1B')) } } } },
  },
  webhooks: { orderShipped: { post: { operationId: 'shipped', 'x-internal': true, requestBody: json(ref('Shipment')), responses: ok } } },
  components: {
    parameters: { UserId: { name: 'id', in: 'path', required: true, schema: { type: 'string' } } },
    responses: { Forbidden: { description: 'no', ...json(ref('Problem')) } },
    schemas: {
      Order: { type: 'object', properties: { id: { type: 'string' }, customer: ref('Customer') } },
      Customer: { type: 'object', properties: { name: { type: 'string' } } },
      Refund: { type: 'object', properties: { reason: ref('RefundReason') } },
      RefundReason: { type: 'string', enum: ['damaged', 'late'] },
      AuditEntry: { type: 'object', properties: { actor: ref('Customer'), parent: ref('AuditEntry') } },
      Problem: { type: 'object', properties: { title: { type: 'string' } } },
      CacheDump: { type: 'object', discriminator: { propertyName: 'kind', mapping: { redis: '#/components/schemas/RedisDump' } } },
      RedisDump: { type: 'object' },
      Shipment: { type: 'object' },
      'A/B': { type: 'object' },
      Unused: { type: 'object' },
    },
    securitySchemes: { key: { type: 'apiKey', in: 'header', name: 'X-Key' } },
  },
};
const swagger2 = {
  swagger: '2.0',
  info: { title: 'Old', version: '1' },
  paths: {
    '/a': { get: { responses: { 200: { description: 'ok', schema: { $ref: '#/definitions/A' } } } } },
    '/b': { get: { 'x-internal': true, parameters: [{ $ref: '#/parameters/Page' }], responses: { 200: { description: 'ok', schema: { $ref: '#/definitions/B' } }, 404: { $ref: '#/responses/Missing' } } } },
  },
  definitions: { A: { type: 'object' }, B: { type: 'object', properties: { c: { $ref: '#/definitions/C' } } }, C: { type: 'object' } },
  parameters: { Page: { name: 'page', in: 'query', type: 'integer' } },
  responses: { Missing: { description: 'missing' } },
};
// The markers on a whole path instead of on each operation, and operations inside callbacks.
const marked = {
  openapi: '3.0.3',
  info: { title: 'Marked', version: '1' },
  tags: [{ name: 'Keys' }, { name: 'Staff' }, { name: 'Hooks' }],
  paths: {
    '/admin/keys': { 'x-internal': true, parameters: [{ $ref: '#/components/parameters/KeyId' }], get: { tags: ['Keys'], responses: { 200: { description: 'ok', ...json(ref('ApiKey')) } } }, delete: { tags: ['Keys'], responses: ok } },
    '/staff': {
      'x-kagger-roles': ['staff'],
      get: { tags: ['Staff'], responses: { 200: { description: 'ok', ...json(ref('Rota')) } } },
      // An operation's own roles take precedence over its path's; an empty list means everyone.
      post: { tags: ['Staff'], 'x-kagger-roles': ['manager'], responses: ok },
      head: { 'x-kagger-roles': [], responses: ok },
    },
    '/hooks': {
      post: {
        tags: ['Hooks'],
        responses: ok,
        callbacks: {
          delivered: { '{$request.body#/url}': { post: { requestBody: json(ref('Delivery')), responses: ok } } },
          audited: { '{$request.body#/auditUrl}': { 'x-internal': true, post: { requestBody: json(ref('AuditRecord')), responses: ok } } },
          mixed: { '{$request.body#/a}': { post: { 'x-kagger-roles': ['staff'], requestBody: json(ref('Rota')), responses: ok }, put: { responses: ok } } },
          shared: { $ref: '#/components/callbacks/Shared' },
        },
      },
    },
  },
  components: {
    parameters: { KeyId: { name: 'id', in: 'query', schema: { type: 'string' } } },
    callbacks: { Shared: { '{$url}': { post: { responses: ok } } } },
    schemas: { ApiKey: { type: 'object' }, Rota: { type: 'object' }, Delivery: { type: 'object' }, AuditRecord: { type: 'object' } },
  },
};
const plain = { openapi: '3.0.3', info: { title: 'Plain', version: '1' }, paths: { '/a': { get: { responses: ok } }, '/empty': {} } };

const inputs = [
  ['a visitor with no roles', shop, {}],
  ['support', shop, { roles: ['support'] }],
  ['admin', shop, { roles: ['admin'] }],
  ['both roles, internal shown', shop, { roles: ['support', 'admin'], showInternal: true }],
  ['internal shown, no roles', shop, { showInternal: true }],
  ['Swagger 2.0', swagger2, {}],
  ['Swagger 2.0, internal shown', swagger2, { showInternal: true }],
  ['markers on whole paths and in callbacks, no roles', marked, {}],
  ['markers on whole paths and in callbacks, staff', marked, { roles: ['staff'] }],
  ['markers on whole paths and in callbacks, manager with internal', marked, { roles: ['manager'], showInternal: true }],
  ['nothing to hide', plain, {}],
];
const cases = inputs.map(([name, document, audience]) => ({ name, audience, document, expected: filterSpec(document, audience) }));
const text = `${JSON.stringify(cases, null, 1)}\n`;
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== text) {
    console.error('tests/fixtures/filter-cases.json is out of date. Run: node scripts/make-filter-cases.mjs');
    process.exit(1);
  }
  console.log(`filter cases are current (${cases.length})`);
} else {
  writeFileSync(file, text);
  console.log(`wrote ${cases.length} cases`);
}
