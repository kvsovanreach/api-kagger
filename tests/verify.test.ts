import { describe, expect, it } from 'vitest';
import { buildModel } from '../src/lib/openapi';
import type { BuiltRequest, LiveResponse } from '../src/lib/request';
import { verifyServer } from '../src/lib/verify';

const pet = { type: 'object', required: ['id', 'name'], properties: { id: { type: 'integer' }, name: { type: 'string' } } };
const json = (schema: object) => ({ content: { 'application/json': { schema } } });
const model = buildModel(
  {
    openapi: '3.0.3',
    info: { title: 'Pets', version: '1' },
    paths: {
      '/pets': {
        get: { operationId: 'listPets', responses: { 200: { description: 'ok', ...json({ type: 'array', items: pet }) } } },
        post: { operationId: 'addPet', requestBody: json(pet), responses: { 201: { description: 'made', ...json(pet) } } },
      },
      '/pets/{id}': {
        get: { operationId: 'getPet', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'ok', ...json(pet) }, 404: { description: 'gone' } } },
      },
      '/feed': { get: { operationId: 'feed', responses: { 200: { description: 'events', content: { 'text/event-stream': {} } } } } },
    },
  },
  'https://api.example/',
);

const answer = (status: number, body: unknown): LiveResponse => {
  const text = body === undefined ? '' : JSON.stringify(body);
  return { status, statusText: '', ms: 3, size: text.length, headers: [], contentType: text ? 'application/json' : '', kind: 'text', body: text } as unknown as LiveResponse;
};
const server = (routes: Record<string, LiveResponse>) => {
  const calls: string[] = [];
  const send = async (request: BuiltRequest) => {
    calls.push(`${request.method} ${new URL(request.url).pathname}`);
    const hit = routes[`${request.method} ${new URL(request.url).pathname}`];
    if (!hit) throw new Error('The request never got a response.');
    return hit;
  };
  return { calls, send };
};
const outcomes = (report: Awaited<ReturnType<typeof verifyServer>>) => report.results.map((r) => `${r.operationId}:${r.outcome}`).join(' ');

describe('verifyServer', () => {
  const routes = { 'GET /pets': answer(200, [{ id: 1, name: 'Rex' }]), 'GET /pets/1': answer(200, { id: 1, name: 'Rex' }), 'POST /pets': answer(201, { id: 2, name: 'Bo' }) };

  it('calls the safe endpoints and skips writes, streams and endpoints without examples', async () => {
    const { calls, send } = server(routes);
    const report = await verifyServer({ model, serverUrl: 'https://api.example', auth: {}, send });
    expect(outcomes(report)).toBe('listPets:ok addPet:skipped getPet:skipped feed:skipped');
    expect(calls).toEqual(['GET /pets']);
    expect(report.results[2].detail).toContain('--param id=');
    expect(report.counts).toEqual({ ok: 1, drift: 0, skipped: 3, error: 0 });
  });

  it('fills parameters from --param and calls writes when asked', async () => {
    const { calls, send } = server(routes);
    const report = await verifyServer({ model, serverUrl: 'https://api.example', auth: {}, params: { id: '1' }, unsafe: true, send });
    expect(outcomes(report)).toBe('listPets:ok addPet:ok getPet:ok feed:skipped');
    expect(calls).toEqual(['GET /pets', 'POST /pets', 'GET /pets/1']);
  });

  it('reports a body that departs from the schema and a status nobody documented', async () => {
    const { send } = server({ 'GET /pets': answer(200, [{ id: 'one', name: 'Rex' }]), 'GET /pets/1': answer(500, { error: 'boom' }) });
    const report = await verifyServer({ model, serverUrl: 'https://api.example', auth: {}, params: { id: '1' }, send });
    const [list, , one] = report.results;
    expect(list.outcome).toBe('drift');
    expect(list.issues).toEqual([{ path: '[0].id', message: 'expected integer, got string' }]);
    expect(one.outcome).toBe('drift');
    expect(one.detail).toContain('Status 500 is not documented');
  });

  it('accepts a documented error unless strict, and reports unreachable servers', async () => {
    const { send } = server({ 'GET /pets/1': answer(404, undefined) });
    const context = { model, serverUrl: 'https://api.example', auth: {}, params: { id: '1' }, send };
    expect(outcomes(await verifyServer(context))).toBe('listPets:error addPet:skipped getPet:ok feed:skipped');
    expect(outcomes(await verifyServer({ ...context, strict: true, only: ['getPet'] }))).toBe('getPet:drift');
    expect(outcomes(await verifyServer({ ...context, bail: true }))).toBe('listPets:error');
    expect(outcomes(await verifyServer({ ...context, only: ['GET /pets/{id}'] }))).toBe('getPet:ok');
  });
});
