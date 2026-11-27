import { describe, expect, it } from 'vitest';
import type { TryValues } from '../src/lib/request';
import { applyVariables, isVariableName, leafPaths, readPath, substitute } from '../src/lib/variables';

describe('variables', () => {
  it('substitutes known names and leaves unknown ones as written', () => {
    expect(substitute('/r/{{id}}?x={{ other }}&y={{missing}}', { id: 'rs_1', other: '2' })).toBe('/r/rs_1?x=2&y={{missing}}');
    expect(substitute('no braces', { id: 'x' })).toBe('no braces');
    expect(substitute('{{a}}{{a}}', { a: '$&' })).toBe('$&$&'); // values are literal, not replacement patterns
  });

  it('fills params, form fields, body and credentials', () => {
    const values: TryValues = { params: { 'path:id': '{{id}}' }, form: { note: 'for {{id}}' }, body: '{"ref":"{{id}}"}', contentType: 'application/json', files: {}, bodyFile: null };
    const out = applyVariables(values, { bearer: '{{token}}' }, { id: 'rs_9', token: 'abc' });
    expect(out.values.params['path:id']).toBe('rs_9');
    expect(out.values.form.note).toBe('for rs_9');
    expect(out.values.body).toBe('{"ref":"rs_9"}');
    expect(out.auth.bearer).toBe('abc');
    expect(applyVariables(values, {}, {}).values).toBe(values); // nothing to do: same object
  });

  it('lists scalar values with paths that read back', () => {
    const json = { id: 'rs_1', total: 85.5, ok: true, nothing: null, payment: { type: 'card' }, items: [{ sku: 'a' }, { sku: 'b' }], 'odd key': 1 };
    const leaves = leafPaths(json);
    expect(leaves.map((l) => l.path)).toEqual(['id', 'total', 'ok', '["odd key"]', 'payment.type', 'items[0].sku', 'items[1].sku']);
    for (const leaf of leaves) expect(String(readPath(json, leaf.path))).toBe(leaf.value);
    expect(readPath(json, 'items[5].sku')).toBeUndefined();
    expect(leafPaths([{ id: 1 }])[0]).toEqual({ path: '[0].id', value: '1' });
    expect(leafPaths('plain')).toEqual([]);
  });

  it('caps what it lists', () => {
    expect(leafPaths(Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, i])), 10)).toHaveLength(10);
  });

  it('validates names', () => {
    expect(['id', 'reservation_id', 'a.b-c', '_x'].every(isVariableName)).toBe(true);
    expect(['', '1x', 'a b', '{{x}}'].some(isVariableName)).toBe(false);
  });
});
