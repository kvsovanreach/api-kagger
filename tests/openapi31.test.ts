import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exampleFromSchema } from '../src/lib/example';
import { buildModel, parseSpec } from '../src/lib/openapi';

const model = buildModel(parseSpec(readFileSync(new URL('./fixtures/openapi31.yaml', import.meta.url), 'utf8')), 'https://x.example/');
const op = (id: string) => model.operations.find((o) => o.id === id)!;

describe('OpenAPI 3.1 features', () => {
  it('reads webhooks as their own group, after the endpoints', () => {
    expect(model.operations.map((o) => [o.kind, o.id])).toEqual([
      ['operation', 'subscribe'],
      ['webhook', 'orderpaidwebhook'],
      ['webhook', 'webhook-post-orderrefunded'],
    ]);
    expect(model.groups.map((g) => g.name)).toEqual(['General', 'Webhooks']);
    expect(model.groups[1].operations).toHaveLength(2);
    expect(op('orderpaidwebhook').path).toBe('orderPaid');
  });

  it('does not apply the caller\'s security to webhooks', () => {
    expect(op('subscribe').security).toEqual([['token']]);
    expect(op('orderpaidwebhook').security).toEqual([]);
  });

  it('keeps every named example and skips external ones', () => {
    const body = op('subscribe').requestBody!.content[0];
    expect(body.examples.map((e) => [e.name, e.summary])).toEqual([['basic', 'Everything'], ['filtered', undefined]]);
    expect(body.example).toEqual({ url: 'https://example.com/hook' });
    const created = op('subscribe').responses[0].content[0];
    expect(created.examples.map((e) => e.name)).toEqual(['paid', 'refunded']);
    expect(op('orderpaidwebhook').requestBody!.content[0].examples).toEqual([]);
  });

  it('reads callbacks, one entry per method', () => {
    const callbacks = op('subscribe').callbacks;
    expect(callbacks.map((c) => [c.name, c.method, c.expression])).toEqual([
      ['onEvent', 'post', '{$request.body#/url}'],
      ['onEvent', 'put', '{$request.body#/url}'],
    ]);
    expect(callbacks[0].requestBody!.content[0].schema!.properties.type.type).toBe('string');
    expect(callbacks[0].responses[0]).toMatchObject({ status: '200', description: 'Received.' });
    expect(op('orderpaidwebhook').callbacks).toEqual([]);
  });

  it('builds examples from 3.1 schema keywords', () => {
    const schema = op('orderpaidwebhook').requestBody!.content[0].schema;
    expect(exampleFromSchema(schema)).toEqual({ type: 'order.paid', id: 'evt_1' });
    const nullable = op('subscribe').requestBody!.content[0].schema!.properties.url;
    expect(exampleFromSchema(nullable)).toBe('https://example.com');
  });
});
