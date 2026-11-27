import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, parseSpec } from '../src/lib/openapi';
import { buildSearchIndex, searchIndex } from '../src/lib/search';

const model = buildModel(parseSpec(readFileSync(new URL('../public/sample.yaml', import.meta.url), 'utf8')), 'https://x.example/');
const index = buildSearchIndex(model);
const find = (q: string) => searchIndex(index, q);
const titles = (q: string) => find(q).map((h) => h.item.title);

describe('search', () => {
  it('indexes every endpoint and schema', () => {
    expect(index.filter((i) => i.kind === 'operation')).toHaveLength(model.operations.length);
    expect(index.filter((i) => i.kind === 'schema')).toHaveLength(model.schemas.length);
    expect(buildSearchIndex(model, false).every((i) => i.kind === 'operation')).toBe(true);
  });

  it('lists endpoints for an empty query', () => {
    expect(find('').every((h) => h.item.kind === 'operation')).toBe(true);
    expect(find('   ')).toHaveLength(model.operations.length);
  });

  it('ranks title matches first', () => {
    expect(titles('cancel')[0]).toBe('Cancel a reservation');
    expect(titles('reservation').slice(0, 3).every((t) => /reservation/i.test(t))).toBe(true);
    expect(titles('Campsite')[0]).toMatch(/^Campsite/);
  });

  it('matches paths, methods and operation ids', () => {
    expect(titles('/guests/me')).toContain('Get the current guest');
    expect(titles('patch')).toEqual(['Update a reservation']);
    expect(titles('uploadCampsitePhoto')).toEqual(['Upload a campsite photo']);
  });

  it('finds parameters, and says where the match was', () => {
    const hit = find('Idempotency-Key')[0];
    expect(hit.item.title).toBe('Create a reservation');
    expect(hit.context).toEqual({ label: 'parameter', excerpt: 'Idempotency-Key — A unique value used to de-duplicate retried requests.' });
  });

  it('finds body and response fields, in endpoints and schemas', () => {
    const hits = find('purchase_order');
    expect(hits.map((h) => h.item.title)).toEqual(expect.arrayContaining(['InvoicePayment', 'Create a reservation', 'PaymentMethod']));
    expect(hits.find((h) => h.item.title === 'InvoicePayment')!.context!.label).toBe('field');
  });

  it('finds words in descriptions with an excerpt', () => {
    const hit = find('settles')[0];
    expect(hit.item.title).toBe('Create a reservation');
    expect(hit.context!.label).toBe('description');
    expect(hit.context!.excerpt).toContain('once payment settles');
  });

  it('finds enum values and schema descriptions', () => {
    expect(titles('autumn')).toContain('Upload a campsite photo');
    expect(titles('cabin')).toContain('CampsiteKind');
    expect(titles('machine-readable')).toContain('Error');
  });

  it('requires every word to match somewhere', () => {
    expect(titles('reservation delete')).toEqual(['Cancel a reservation']);
    expect(find('reservation zzzz')).toEqual([]);
  });

  it('does not add a context line when the title already explains the match', () => {
    expect(find('receipt')[0].context).toBeUndefined();
  });
});
