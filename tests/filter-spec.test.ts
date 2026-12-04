import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { buildModel } from '../src/lib/openapi';

const { filterSpec } = createRequire(import.meta.url)('../adapters/node/filter-spec.cjs');

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: object) => ({ content: { 'application/json': { schema } } });
const doc = () => ({
  openapi: '3.0.3',
  info: { title: 'Shop', version: '1' },
  tags: [{ name: 'Orders' }, { name: 'Admin' }, { name: 'Ops' }],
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
  },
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
      Unused: { type: 'object' },
    },
    securitySchemes: { key: { type: 'apiKey', in: 'header', name: 'X-Key' } },
  },
});
const ops = (d: any) => buildModel(d, 'https://x.example/').operations.map((o) => o.operationId).join(',');
const schemas = (d: any) => Object.keys(d.components?.schemas ?? {}).join(',');

describe('filterSpec', () => {
  it('removes what a visitor without roles may not see, and everything only that used', () => {
    const source = doc();
    const out = filterSpec(source);
    expect(ops(out)).toBe('list');
    expect(Object.keys(out.paths)).toEqual(['/orders']);
    // Order and Customer are still used; Unused was never referenced, so it is not this filter's business.
    expect(schemas(out)).toBe('Order,Customer,Unused');
    expect(out.components.parameters).toBeUndefined();
    expect(out.components.responses).toBeUndefined();
    expect(out.components.securitySchemes).toEqual(source.components.securitySchemes);
    expect(out.tags.map((t: any) => t.name)).toEqual(['Orders']);
    const text = JSON.stringify(out);
    for (const secret of ['refund', 'Refund', 'purge', 'AuditEntry', 'debug', 'CacheDump', 'RedisDump', 'Problem', 'x-kagger-roles', 'support', 'admin']) expect(text, secret).not.toContain(secret);
    // The input is untouched.
    expect(ops(doc())).toBe(ops(source));
    expect(source.paths['/orders'].post['x-kagger-roles']).toEqual(['support']);
  });

  it('keeps what a role allows', () => {
    const support = filterSpec(doc(), { roles: ['support'] });
    expect(ops(support)).toBe('list,refund');
    expect(schemas(support)).toBe('Order,Customer,Refund,RefundReason,Unused');
    expect(support.tags.map((t: any) => t.name)).toEqual(['Orders', 'Admin']);
    const admin = filterSpec(doc(), { roles: ['admin'] });
    expect(ops(admin)).toBe('list,purge');
    expect(schemas(admin)).toBe('Order,Customer,AuditEntry,Problem,Unused');
    expect(admin.components.parameters.UserId).toBeDefined();
  });

  it('keeps internal endpoints when asked, and marks nothing for the page to hide again', () => {
    const all = filterSpec(doc(), { roles: ['support', 'admin'], showInternal: true });
    expect(ops(all)).toBe('list,refund,purge,debug');
    expect(schemas(all)).toBe(schemas(doc()));
    expect(JSON.stringify(all)).not.toMatch(/x-internal|x-kagger-roles/);
  });

  it('handles Swagger 2.0 definitions and documents with nothing to hide', () => {
    const old = { swagger: '2.0', info: { title: 'Old', version: '1' }, paths: { '/a': { get: { responses: { 200: { description: 'ok', schema: { $ref: '#/definitions/A' } } } } }, '/b': { get: { 'x-internal': true, responses: { 200: { description: 'ok', schema: { $ref: '#/definitions/B' } } } } } }, definitions: { A: { type: 'object' }, B: { type: 'object' } } };
    const out = filterSpec(old);
    expect(Object.keys(out.paths)).toEqual(['/a']);
    expect(Object.keys(out.definitions)).toEqual(['A']);
    const plain = { openapi: '3.0.3', info: { title: 'P', version: '1' }, paths: { '/a': { get: { responses: { 200: { description: 'ok' } } } } } };
    expect(filterSpec(plain)).toEqual(plain);
  });
});

describe('the cases every implementation shares', () => {
  it('are current, and the copies beside the Python and Go tests match', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
    const cases = JSON.parse(read('./fixtures/filter-cases.json'));
    expect(cases.length).toBeGreaterThanOrEqual(8);
    // Regenerate with: node scripts/make-filter-cases.mjs && cp tests/fixtures/filter-cases.json adapters/{python/tests,go/testdata}/
    for (const c of cases) expect(filterSpec(c.document, c.audience), c.name).toEqual(c.expected);
    expect(read('../adapters/python/tests/filter-cases.json')).toBe(read('./fixtures/filter-cases.json'));
    expect(read('../adapters/go/testdata/filter-cases.json')).toBe(read('./fixtures/filter-cases.json'));
  });
});
