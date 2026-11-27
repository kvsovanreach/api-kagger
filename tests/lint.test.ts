import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lintSpec, summarize } from '../src/lib/lint';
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
