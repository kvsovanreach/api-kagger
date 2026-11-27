import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_RULES, checkLintConfig, lintSpec, summarize, type LintConfig } from '../src/lib/lint';
import { locate } from '../src/lib/locate';
import { parseSpec } from '../src/lib/openapi';

const rules = (doc: unknown) => lintSpec(doc).issues.map((i) => `${i.severity}:${i.rule}`);

describe('lintSpec', () => {
  it('finds nothing serious in the sample spec', () => {
    const report = lintSpec(parseSpec(readFileSync(new URL('../public/sample.yaml', import.meta.url), 'utf8')));
    expect(report.counts.error).toBe(0);
    expect(report.counts.warning).toBe(0);
    // What is left are real, minor gaps in the sample.
    expect(new Set(report.issues.map((i) => i.rule))).toEqual(new Set(['operation-description', 'error-response', 'request-body-missing', 'schema-descriptions']));
  });

  it('flags a thin spec', () => {
    const doc = {
      openapi: '3.0.3',
      info: { title: 'Thin' },
      tags: [{ name: 'Declared' }],
      paths: {
        '/things/{id}': {
          get: { tags: ['Loose'], operationId: 'same', parameters: [{ name: 'thingId', in: 'path', required: true }], responses: { 404: {} }, security: [{ ghost: [] }] },
          post: { operationId: 'same', deprecated: true, responses: {} },
        },
      },
      components: { schemas: { Orphan: { type: 'object', required: ['missing'], properties: { a: { type: 'string' }, b: { type: 'string' }, c: { type: 'string' } } } } },
    };
    const found = rules(doc);
    for (const expected of [
      'warning:info-version', 'warning:info-description', 'warning:servers',
      'warning:operation-summary', 'error:operation-id-unique',
      'error:path-params', 'warning:parameter-schema', 'info:parameter-description',
      'warning:success-response', 'error:response-description', 'error:responses',
      'error:security-defined', 'info:deprecation-note', 'info:tag-declared',
      'info:schema-unused', 'info:schema-descriptions', 'warning:schema-required', 'info:request-body-missing',
    ]) expect(found).toContain(expected);
    // Both directions of the path-parameter mismatch are reported.
    expect(lintSpec(doc).issues.filter((i) => i.rule === 'path-params' && i.where.startsWith('GET')).map((i) => i.message)).toEqual([
      'The path has {id} but no path parameter named "id" is defined.',
      'Path parameter "thingId" is defined but the path has no {thingId}.',
    ]);
  });

  it('sorts by severity and links issues to sections', () => {
    const report = lintSpec({ openapi: '3.0.3', info: { title: 'T', version: '1', description: 'd' }, servers: [{ url: '/' }], paths: { '/a': { get: { operationId: 'getA', responses: {} } } } });
    expect(report.issues[0]).toMatchObject({ severity: 'error', rule: 'responses', where: 'GET /a', sectionId: 'op-geta' });
    const severities = report.issues.map((i) => i.severity);
    expect(severities).toEqual([...severities].sort((a, b) => ['error', 'warning', 'info'].indexOf(a) - ['error', 'warning', 'info'].indexOf(b)));
  });

  it('summarizes counts', () => {
    expect(summarize({ error: 1, warning: 2, info: 0 })).toBe('1 error, 2 warnings');
    expect(summarize({ error: 0, warning: 0, info: 1 })).toBe('1 suggestion');
    expect(summarize({ error: 0, warning: 0, info: 0 })).toBe('no problems found');
  });
});

describe('lint config', () => {
  const ok = { responses: { 200: { description: 'ok' }, 400: { description: 'bad' } } };
  const doc = () => ({
    openapi: '3.0.3',
    info: { title: 'Shop', version: '1', description: 'A shop.' },
    servers: [{ url: 'https://api.example' }],
    tags: [{ name: 'Orders' }],
    paths: {
      '/orders': {
        get: { operationId: 'listOrders', summary: 'List', description: 'All orders.', tags: ['Orders'], parameters: [{ name: 'page_size', in: 'query', description: 'Size.', schema: { type: 'integer' } }], ...ok },
        post: { operationId: 'create_order', description: 'Create one.', tags: ['Orders'], 'x-kagger-lint-ignore': ['operation-summary'], requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } }, ...ok },
      },
      '/Order_Items': { get: { operationId: 'listItems', tags: ['Orders'], 'x-kagger-lint-ignore': true, responses: {} } },
    },
    components: {
      securitySchemes: { key: { type: 'apiKey', in: 'header', name: 'X-Key' } },
      schemas: { Order: { type: 'object', properties: { id: { type: 'string', description: 'Id.' }, TotalPrice: { type: 'number', description: 'Total.' } } } },
    },
  });
  const rules = (report: ReturnType<typeof lintSpec>) => report.issues.map((i) => `${i.severity}:${i.rule}`).sort().join(' ');

  it('honours x-kagger-lint-ignore on an operation', () => {
    expect(rules(lintSpec(doc()))).toBe('');
  });

  it('honours x-kagger-lint-ignore on the document and on a schema', () => {
    const d: any = doc();
    delete d.paths['/orders'].post.requestBody;
    expect(rules(lintSpec(d))).toBe('info:request-body-missing info:schema-unused');
    d.components.schemas.Order['x-kagger-lint-ignore'] = ['schema-unused'];
    d['x-kagger-lint-ignore'] = ['request-body-missing'];
    expect(rules(lintSpec(d))).toBe('');
  });

  it('applies presets and severity overrides', () => {
    const d: any = doc();
    delete d.paths['/orders'].get.description;
    delete d.info.description;
    expect(rules(lintSpec(d))).toBe('info:operation-description warning:info-description');
    expect(rules(lintSpec(d, undefined, { extends: 'strict' }))).toBe('error:info-description warning:operation-description');
    expect(rules(lintSpec(d, undefined, { extends: 'minimal' }))).toBe('');
    expect(rules(lintSpec(d, undefined, { rules: { 'info-description': 'off', 'operation-description': 'error' } }))).toBe('error:operation-description');
  });

  it('runs custom rules against operations, parameters, paths and properties', () => {
    const config: LintConfig = {
      custom: [
        { id: 'id-camel', target: 'operation', field: 'operationId', casing: 'camel', severity: 'error' },
        { id: 'param-camel', target: 'parameter', casing: 'camel', when: { in: 'query' } },
        { id: 'path-kebab', target: 'path', pattern: '^(/([a-z0-9-]+|\\{[^}]+\\}))+$', message: '{value} should be lower-case.' },
        { id: 'prop-camel', target: 'property', casing: 'camel', severity: 'info' },
        { id: 'owner', target: 'operation', field: 'x-owner', when: { method: 'post' } },
        { id: 'contact', target: 'info', field: 'contact.email' },
      ],
    };
    const report = lintSpec(doc(), undefined, config);
    expect(rules(report)).toBe('error:id-camel info:prop-camel warning:contact warning:owner warning:param-camel warning:path-kebab');
    expect(report.issues.find((i) => i.rule === 'id-camel')!.where).toBe('POST /orders');
    expect(report.issues.find((i) => i.rule === 'path-kebab')!.message).toBe('/Order_Items should be lower-case.');
    expect(report.issues.find((i) => i.rule === 'prop-camel')!.where).toBe('schema Order.TotalPrice');
    expect(rules(lintSpec(doc(), undefined, { ...config, extends: 'minimal', rules: { owner: 'off' } }))).toBe('error:id-camel info:prop-camel warning:contact warning:param-camel warning:path-kebab');
  });

  it('checks a config before it is used', () => {
    expect(checkLintConfig({ extends: 'strict', rules: { servers: 'off', mine: 'error' }, custom: [{ id: 'mine', target: 'schema', casing: 'pascal' }] })).toEqual([]);
    expect(checkLintConfig({ extend: 'strict' })[0]).toContain('Unknown setting "extend"');
    expect(checkLintConfig({ custom: [{ id: 'servers', target: 'info' }, { id: 'a', target: 'schema', pattern: '(' }] })).toEqual([
      'Custom rule "servers" has the id of a built-in rule.',
      'Custom rule "a": "pattern" is not a valid regular expression.',
    ]);
  });

  it('lists every rule it can report', () => {
    const source = readFileSync(new URL('../src/lib/lint.ts', import.meta.url), 'utf8');
    const used = new Set([...source.matchAll(/add\('(?:error|warning|info)', '([a-z-]+)'/g)].map((m) => m[1]));
    expect([...used].sort()).toEqual(Object.keys(BUILT_IN_RULES).sort());
  });
});

describe('locate', () => {
  const yaml = `openapi: 3.0.3
info:
  title: Shop
paths:
  /orders/{id}:
    get:
      summary: One
    delete:
      responses:
        '204': { description: gone }
components:
  schemas:
    Order:
      type: object
`;
  it('finds a key in YAML, and the nearest parent when the key is missing', () => {
    expect(locate(yaml, ['paths', '/orders/{id}', 'delete'])).toEqual({ line: 8, column: 5, endColumn: 11 });
    expect(locate(yaml, ['paths', '/orders/{id}', 'delete', 'responses', '204'])?.line).toBe(10);
    expect(locate(yaml, ['components', 'schemas', 'Order', 'properties', 'id'])?.line).toBe(13);
    expect(locate(yaml, ['servers'])).toEqual({ line: 1, column: 1, endColumn: 2 });
  });

  it('finds keys in JSON and in Swagger 2.0 documents', () => {
    const json = JSON.stringify({ swagger: '2.0', info: { title: 'Old' }, paths: { '/a': { get: {} } }, definitions: { Pet: { type: 'object' } } }, null, 2);
    expect(locate(json, ['paths', '/a', 'get'])?.line).toBe(8);
    expect(locate(json, ['components', 'schemas', 'Pet'])?.line).toBe(12);
  });

  it('gives every finding a pointer that resolves', () => {
    const report = lintSpec(parseSpec(yaml));
    expect(report.issues.find((i) => i.rule === 'responses')!.pointer).toEqual(['paths', '/orders/{id}', 'get']);
    expect(locate(yaml, report.issues.find((i) => i.rule === 'schema-unused')!.pointer)?.line).toBe(13);
    expect(report.issues.every((i) => Array.isArray(i.pointer))).toBe(true);
  });
});
