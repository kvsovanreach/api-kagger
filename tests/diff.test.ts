import { describe, expect, it } from 'vitest';
import { diffModels, renderChangelog, summarizeDiff } from '../src/lib/diff';
import { buildModel } from '../src/lib/openapi';

const base = () => ({
  openapi: '3.0.3',
  info: { title: 'Shop', version: '1.0.0' },
  servers: [{ url: 'https://api.shop.example' }],
  paths: {
    '/orders': {
      get: {
        summary: 'List orders',
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }, { name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'paid', 'void'] } }],
        responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Order' } } } } } },
      },
      post: {
        summary: 'Create an order',
        requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['sku'], properties: { sku: { type: 'string' }, note: { type: 'string' } } } } } },
        responses: { 201: { description: 'created' }, 422: { description: 'invalid' } },
      },
    },
    '/orders/{id}': { delete: { summary: 'Cancel', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 204: { description: 'gone' } } } },
  },
  components: { schemas: { Order: { type: 'object', required: ['id', 'total'], properties: { id: { type: 'string' }, total: { type: 'number' }, state: { type: 'string', enum: ['open', 'paid'] } } } } },
});
const diff = (edit: (doc: any) => void) => {
  const next = base();
  edit(next);
  return diffModels(buildModel(base(), 'https://x/'), buildModel(next, 'https://x/'));
};
const lines = (edit: (doc: any) => void) => diff(edit).changes.map((c) => `${c.kind} | ${c.where} | ${c.message}`);

describe('diffModels', () => {
  it('reports nothing for identical specs', () => {
    expect(diff(() => {}).changes).toEqual([]);
    expect(summarizeDiff(diff(() => {}).counts)).toBe('no changes');
  });

  it('treats removed endpoints as breaking and new ones as added', () => {
    expect(lines((d) => { delete d.paths['/orders/{id}']; d.paths['/health'] = { get: { summary: 'Health', responses: { 200: { description: 'ok' } } } }; })).toEqual([
      'breaking | DELETE /orders/{id} | Endpoint removed (Cancel).',
      'added | GET /health | New endpoint: Health.',
    ]);
  });

  it('knows which parameter changes break callers', () => {
    expect(lines((d) => {
      const params = d.paths['/orders'].get.parameters;
      params[0].required = true; // optional → required
      params[1].schema.enum = ['open', 'paid']; // a value callers may send is gone
      params.push({ name: 'cursor', in: 'query', schema: { type: 'string' } });
      params.push({ name: 'tenant', in: 'header', required: true, schema: { type: 'string' } });
    })).toEqual([
      'breaking | GET /orders | The query parameter `limit` is now required.',
      'breaking | GET /orders | `status` no longer allows "void".',
      'breaking | GET /orders | The header parameter `tenant` was added and is required.',
      'added | GET /orders | The query parameter `cursor` was added.',
    ]);
  });

  it('judges request and response schemas in opposite directions', () => {
    expect(lines((d) => {
      const body = d.paths['/orders'].post.requestBody.content['application/json'].schema;
      body.required.push('note'); // more demanded of the caller
      body.properties.coupon = { type: 'string' }; // optional extra
      const order = d.components.schemas.Order;
      delete order.properties.total; // something callers read is gone
      order.required = ['id'];
      order.properties.currency = { type: 'string' };
      order.properties.state.enum.push('refunded'); // a new case to handle
      order.properties.id.type = 'integer';
    })).toEqual([
      'breaking | GET /orders | Response 200: `[].id` changed type from string to integer.',
      'breaking | GET /orders | Response 200: `[].total` was removed.',
      'breaking | POST /orders | Request: `note` is now required.',
      'changed | GET /orders | Response 200: `[].state` now also allows "refunded".',
      'added | GET /orders | Response 200: `[].currency` was added.',
      'added | POST /orders | Request: `coupon` was added.',
    ]);
  });

  it('covers responses, deprecation, credentials and servers', () => {
    expect(lines((d) => {
      delete d.paths['/orders'].post.responses[201];
      d.paths['/orders'].post.responses[200] = { description: 'ok' };
      d.paths['/orders'].get.deprecated = true;
      d.components.securitySchemes = { key: { type: 'apiKey', in: 'header', name: 'X-Key' } };
      d.paths['/orders/{id}'].delete.security = [{ key: [] }];
      d.servers = [{ url: 'https://api2.shop.example' }];
    })).toEqual([
      'breaking | POST /orders | Response 201 is no longer documented.',
      'breaking | DELETE /orders/{id} | Credentials are now required (key).',
      'deprecated | GET /orders | Deprecated.',
      'changed | API | Server https://api.shop.example was removed.',
      'added | POST /orders | Response 200 is now documented.',
      'added | API | Server https://api2.shop.example was added.',
    ]);
  });

  it('links changes to sections of the new version and counts them', () => {
    const report = diff((d) => { d.info.version = '2.0.0'; d.paths['/orders'].get.deprecated = true; delete d.paths['/orders/{id}']; });
    expect(report).toMatchObject({ from: '1.0.0', to: '2.0.0', counts: { breaking: 1, deprecated: 1, changed: 0, added: 0 } });
    expect(report.changes.map((c) => c.sectionId)).toEqual([undefined, 'op-get-orders']);
    expect(summarizeDiff(report.counts)).toBe('1 breaking, 1 deprecated');
  });

  it('renders a Markdown changelog', () => {
    const report = diff((d) => { d.info.version = '1.1.0'; d.paths['/orders'].get.parameters[0].required = true; d.paths['/orders'].get.parameters.push({ name: 'tenant', in: 'header', required: true }); d.paths['/health'] = { get: { responses: { 200: { description: 'ok' } } } }; });
    expect(renderChangelog(report)).toBe([
      '## 1.1.0 (since 1.0.0)', '',
      '### Breaking changes', '',
      '- **GET /orders**',
      '  - The query parameter `limit` is now required.',
      '  - The header parameter `tenant` was added and is required.',
      '',
      '### Added', '',
      '- **GET /health** — New endpoint.',
      '',
    ].join('\n'));
    expect(renderChangelog(diff((d) => { d.info.version = '1.0.1'; }))).toContain('No changes to the API.');
  });
});
