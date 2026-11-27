import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mockResponse } from '../src/lib/mock';
import { buildModel, parseSpec } from '../src/lib/openapi';
import { validateResponse } from '../src/lib/validate';

const model = buildModel(parseSpec(readFileSync(new URL('../public/sample.yaml', import.meta.url), 'utf8')), 'https://x.example/');
const call = (method: string, url: string, headers: Record<string, string> = {}) => mockResponse(model, { method, url, headers });
const auth = { authorization: 'Bearer anything' };

describe('mockResponse', () => {
  it('answers with an example generated from the schema', () => {
    const res = call('GET', '/v1/campsites/cs_1');
    expect(res.status).toBe(200);
    expect(res.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(res.body)).toMatchObject({ id: 'cs_pine_ridge', name: 'Pine Ridge', region: 'north', capacity: 4 });
    expect(res.operation!.operationId).toBe('getCampsite');
  });

  it('produces responses that pass validation against the same spec', () => {
    for (const [method, url] of [['GET', '/campsites'], ['GET', '/campsites/x'], ['GET', '/reservations'], ['POST', '/reservations'], ['GET', '/guests/me']] as const) {
      const res = call(method, url, auth);
      const live = { status: res.status, statusText: '', ms: 0, size: res.body.length, contentType: res.headers['Content-Type'] ?? '', headers: [], kind: 'text' as const, body: res.body };
      expect([url, validateResponse(res.operation!, live).result]).toEqual([url, 'match']);
    }
  });

  it('uses the documented status for the first success response', () => {
    expect(call('POST', '/reservations', auth).status).toBe(201);
    const deleted = call('DELETE', '/reservations/rs_1', auth);
    expect([deleted.status, deleted.body]).toEqual([204, '']);
    expect(call('POST', '/guests/me/export', auth).status).toBe(202);
  });

  it('asks for credentials where the spec does, without checking their value', () => {
    const res = call('GET', '/reservations');
    expect(res.status).toBe(401);
    expect(JSON.parse(res.body).error.code).toBe('unauthorized');
    expect(call('GET', '/reservations', auth).status).toBe(200);
    expect(call('GET', '/guests/me', { 'x-api-key': 'k' }).status).toBe(200);
    expect(call('GET', '/campsites').status).toBe(200); // public
  });

  it('lets the caller choose a status and a named example with Prefer', () => {
    const notFound = call('GET', '/campsites/nope', { prefer: 'code=404' });
    expect(notFound.status).toBe(404);
    expect(JSON.parse(notFound.body).error.code).toBe('not_found');
    expect(call('GET', '/campsites', { prefer: 'code=500' })).toMatchObject({ status: 400 });
    expect(JSON.parse(call('GET', '/campsites', { prefer: 'code=500' }).body).error.message).toContain('documents no 500 response');
  });

  it('distinguishes an unknown path from a wrong method', () => {
    expect(call('GET', '/nowhere').status).toBe(404);
    const wrong = call('PUT', '/campsites/cs_1');
    expect(wrong.status).toBe(405);
    expect(wrong.headers.Allow).toBe('GET');
  });

  it('checks required query and header parameters', () => {
    const spec = { openapi: '3.0.3', info: { title: 't', version: '1' }, paths: { '/search': { get: { parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'ok', content: { 'text/plain': { example: 'found' } } } } } } } };
    const small = buildModel(spec, 'https://x/');
    expect(mockResponse(small, { method: 'GET', url: '/search', headers: {} })).toMatchObject({ status: 400 });
    expect(mockResponse(small, { method: 'GET', url: '/search?q=a', headers: {} })).toMatchObject({ status: 200, body: 'found', headers: { 'Content-Type': 'text/plain' } });
  });
});
