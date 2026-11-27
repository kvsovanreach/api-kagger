import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, parseSpec, type Operation } from '../src/lib/openapi';
import type { LiveResponse } from '../src/lib/request';
import { findResponse, validateResponse, validateSchema } from '../src/lib/validate';

const model = buildModel(parseSpec(readFileSync(new URL('../public/sample.yaml', import.meta.url), 'utf8')), 'https://x.example/');
const op = (id: string) => model.operations.find((o) => o.operationId === id)!;
const json = (status: number, body: unknown, contentType = 'application/json'): LiveResponse => {
  const text = body === undefined ? '' : JSON.stringify(body);
  return { status, statusText: '', ms: 1, size: text.length, contentType: text ? contentType : '', headers: [], kind: 'text', body: text };
};
const messages = (value: unknown, schema: object) => validateSchema(value, schema).issues.map((i) => `${i.path}: ${i.message}`);

const campsite = { id: 'cs_1', name: 'Pine', region: 'north', kind: 'tent', capacity: 4, price_per_night: 28.5 };

describe('validateSchema', () => {
  it('accepts a value that fits', () => {
    expect(messages({ a: 1, b: ['x'], c: null }, {
      type: 'object',
      required: ['a'],
      properties: { a: { type: 'integer', minimum: 1 }, b: { type: 'array', items: { type: 'string' } }, c: { type: 'string', nullable: true } },
    })).toEqual([]);
  });

  it('reports types, required properties and enums with their paths', () => {
    expect(messages({ id: 5, tags: ['a', 2], status: 'gone' }, {
      type: 'object',
      required: ['id', 'name'],
      properties: {
        id: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        status: { enum: ['open', 'closed'] },
      },
    })).toEqual([
      'name: is required but missing',
      'id: expected string, got integer',
      'tags[1]: expected string, got integer',
      'status: "gone" is not one of the allowed values ("open", "closed")',
    ]);
  });

  it('checks numbers, strings and arrays against their limits', () => {
    expect(messages(0, { type: 'integer', minimum: 1 })).toEqual([': 0 is below the minimum of 1']);
    expect(messages(5, { type: 'number', exclusiveMinimum: 5 })).toEqual([': 5 must be greater than 5']);
    expect(messages(5, { type: 'number', maximum: 5, exclusiveMaximum: true })).toEqual([': 5 must be less than 5']);
    expect(messages(1.5, { type: 'integer' })).toEqual([': expected integer, got number']);
    expect(messages(2, { type: 'number' })).toEqual([]);
    expect(messages('abcd', { type: 'string', maxLength: 3 })).toEqual([': is 4 characters long; the maximum is 3']);
    expect(messages('ab', { type: 'string', pattern: '^\\d+$' })).toEqual([': "ab" does not match the pattern ^\\d+$']);
    expect(messages('nope', { type: 'string', format: 'date' })).toEqual([': "nope" is not a valid date']);
    expect(messages('2026-07-03', { type: 'string', format: 'date' })).toEqual([]);
    expect(messages([], { type: 'array', minItems: 1 })).toEqual([': has 0 items; the minimum is 1']);
  });

  it('handles 3.1 type arrays and null', () => {
    expect(messages(null, { type: ['string', 'null'] })).toEqual([]);
    expect(messages(null, { type: 'string' })).toEqual([': expected string, got null']);
    expect(messages(3, { type: ['string', 'null'] })).toEqual([': expected string or null, got integer']);
  });

  it('applies allOf, anyOf and oneOf', () => {
    const card = { title: 'Card', type: 'object', required: ['type', 'token'], properties: { type: { enum: ['card'] }, token: { type: 'string' } } };
    const invoice = { title: 'Invoice', type: 'object', required: ['type', 'email'], properties: { type: { enum: ['invoice'] }, email: { type: 'string' } } };
    expect(messages({ type: 'card', token: 't' }, { oneOf: [card, invoice] })).toEqual([]);
    // Reported against the variant it most nearly fits.
    expect(messages({ type: 'invoice' }, { oneOf: [card, invoice] })).toEqual(['email: is required but missing (closest variant: Invoice)']);
    expect(messages('x', { oneOf: [{ type: 'string' }, { type: 'string', maxLength: 5 }] })).toEqual([
      ': matches 2 of the oneOf variants; exactly one is allowed',
    ]);
    expect(messages('x', { anyOf: [{ type: 'string' }, { type: 'string', maxLength: 5 }] })).toEqual([]);
    expect(messages({ a: 'x' }, { allOf: [{ required: ['a'] }, { required: ['b'] }] })).toEqual(['b: is required but missing']);
  });

  it('respects additionalProperties and writeOnly', () => {
    expect(messages({ a: 1, extra: 1 }, { type: 'object', properties: { a: {} }, additionalProperties: false })).toEqual(['extra: is not a documented property']);
    expect(messages({ a: 1, extra: 'x' }, { type: 'object', properties: { a: {} }, additionalProperties: { type: 'integer' } })).toEqual(['extra: expected integer, got string']);
    expect(messages({ a: 1, extra: 1 }, { type: 'object', properties: { a: {} } })).toEqual([]);
    expect(messages({}, { type: 'object', required: ['password'], properties: { password: { type: 'string', writeOnly: true } } })).toEqual([]);
  });

  it('caps the listed issues but keeps the true count', () => {
    const result = validateSchema(Array.from({ length: 100 }, () => 'x'), { type: 'array', items: { type: 'integer' } });
    expect(result.total).toBe(100);
    expect(result.issues).toHaveLength(25);
  });

  it('survives recursive schemas', () => {
    const guest = op('getCurrentGuest').responses[0].content[0].schema!;
    expect(validateSchema({ id: 'g', name: 'n', email: 'a@b.co', referred_by: { id: 'h', name: 'm', email: 'c@d.co', referred_by: { anything: true } } }, guest).total).toBe(0);
  });
});

describe('validateResponse', () => {
  it('matches a conforming response', () => {
    expect(validateResponse(op('getCampsite'), json(200, campsite))).toMatchObject({ result: 'match', summary: 'Matches the documented 200 response.' });
  });

  it('lists the differences for a non-conforming body', () => {
    const result = validateResponse(op('listCampsites'), json(200, { data: [campsite, { ...campsite, capacity: 0, region: 'up' }] }));
    expect(result.result).toBe('mismatch');
    expect(result.summary).toBe('2 differences from the documented 200 response.');
    expect(result.issues.map((i) => i.path)).toEqual(['data[1].region', 'data[1].capacity']);
  });

  it('flags statuses and content types the spec does not list', () => {
    expect(validateResponse(op('getCampsite'), json(500, { error: {} }))).toMatchObject({ result: 'undocumented' });
    expect(validateResponse(op('getCampsite'), json(200, campsite, 'text/html')).summary).toContain('Content type text/html is not listed');
  });

  it('compares body presence with the documentation', () => {
    expect(validateResponse(op('cancelReservation'), json(204, undefined)).result).toBe('match');
    expect(validateResponse(op('cancelReservation'), json(204, { ok: true })).summary).toContain('has none');
    expect(validateResponse(op('getCampsite'), json(200, undefined)).summary).toContain('The body is empty');
    expect(validateResponse(op('getCampsite'), { ...json(200, campsite), body: '{oops', size: 5 }).summary).toContain('could not be parsed');
  });

  it('checks only status and type for non-JSON bodies', () => {
    const png: LiveResponse = { status: 200, statusText: '', ms: 1, size: 10, contentType: 'image/png', headers: [], kind: 'image', body: '' };
    expect(validateResponse(op('getCampsitePhoto'), png)).toMatchObject({ result: 'match', summary: 'Status and content type match the documented 200 response.' });
  });

  it('falls back to range and default responses', () => {
    const ranged = { responses: [{ status: '2XX', content: [] }, { status: 'default', content: [] }] } as unknown as Operation;
    expect(findResponse(ranged, 201)!.status).toBe('2XX');
    expect(findResponse(ranged, 404)!.status).toBe('default');
    expect(validateResponse({ responses: [] } as unknown as Operation, json(200, {})).result).toBe('unchecked');
  });
});
