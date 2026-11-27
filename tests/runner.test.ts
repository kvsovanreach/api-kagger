import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exportCollection, importFromText, newRequest } from '../src/lib/collection';
import { mockResponse } from '../src/lib/mock';
import { buildModel, parseSpec } from '../src/lib/openapi';
import type { BuiltRequest, LiveResponse } from '../src/lib/request';
import { checksFrom, runCollection } from '../src/lib/runner';

const model = buildModel(parseSpec(readFileSync(new URL('../public/sample.yaml', import.meta.url), 'utf8')), 'https://x.example/');
const op = (id: string) => model.operations.find((o) => o.operationId === id)!;
const SERVER = 'https://api.test';
const sent: BuiltRequest[] = [];
/** Answers from the spec, like the mock server, and records what was asked. */
const send = async (request: BuiltRequest): Promise<LiveResponse> => {
  sent.push(request);
  const answer = mockResponse(model, { method: request.method, url: request.url.slice(SERVER.length), headers: Object.fromEntries(Object.entries(request.headers).map(([k, v]) => [k.toLowerCase(), v])) });
  return { status: answer.status, statusText: '', ms: 5, size: answer.body.length, contentType: answer.headers['Content-Type'] ?? '', headers: [], kind: 'text', body: answer.body };
};
const saved = (name: string, id: string, values: object = {}, extras = {}) => newRequest(name, op(id).id, { params: {}, body: '', contentType: null, form: {}, ...values }, extras);
const context = (extra = {}) => ({ model, serverUrl: SERVER, auth: { bearerAuth: 'tok' }, variables: {}, send, ...extra });

describe('runCollection', () => {
  it('runs requests in order and passes ones that fit the spec', async () => {
    sent.length = 0;
    const report = await runCollection([saved('List', 'listCampsites'), saved('One', 'getCampsite')], context());
    expect(report).toMatchObject({ passed: 2, failed: 0 });
    expect(report.steps.map((s) => [s.name, s.status, s.ok, s.checks.map((c) => c.label)])).toEqual([
      ['List', 200, true, ['matches the spec']],
      ['One', 200, true, ['matches the spec']],
    ]);
    expect(sent.map((r) => r.url)).toEqual([`${SERVER}/campsites`, `${SERVER}/campsites/cs_pine_ridge`]);
  });

  it('carries a captured value into the next request and into credentials', async () => {
    sent.length = 0;
    const report = await runCollection(
      [
        saved('Book', 'createReservation', {}, { captures: [{ path: 'id', name: 'rid' }], checks: [{ type: 'status', equals: 201 }, { type: 'path', path: 'status', is: 'equal', value: 'pending' }] }),
        saved('Read it back', 'getReservation', { params: { 'path:reservationId': '{{rid}}' } }, { checks: [{ type: 'path', path: 'id', is: 'present' }, { type: 'time', below: 1000 }] }),
      ],
      context({ auth: { bearerAuth: '{{token}}' }, variables: { token: 'secret-1' } }),
    );
    expect(report.failed).toBe(0);
    expect(sent[1].url).toBe(`${SERVER}/reservations/rs_1001`);
    expect(sent[0].headers.Authorization).toBe('Bearer secret-1');
  });

  it('fails a step whose checks do not hold, and says why', async () => {
    const report = await runCollection([saved('Wrong status', 'listCampsites', {}, { checks: [{ type: 'status', equals: 201 }, { type: 'path', path: 'data[0].name', is: 'equal', value: 'Nowhere' }, { type: 'path', path: 'missing', is: 'present' }] })], context());
    expect(report).toMatchObject({ passed: 0, failed: 1 });
    expect(report.steps[0].checks.map((c) => [c.ok, c.label, c.detail])).toEqual([
      [false, 'status is 201', 'got 200'],
      [false, 'data[0].name is Nowhere', 'got "Pine Ridge"'],
      [false, 'missing is present', 'it is missing'],
    ]);
  });

  it('reports drift from the spec, network failures and unknown endpoints', async () => {
    const drift = async (): Promise<LiveResponse> => ({ status: 200, statusText: '', ms: 1, size: 9, contentType: 'application/json', headers: [], kind: 'text', body: '{"id": 7}' });
    const a = await runCollection([saved('Drift', 'getCampsite')], context({ send: drift }));
    expect(a.steps[0].ok).toBe(false);
    expect(a.steps[0].checks[0].detail).toMatch(/differences from the documented 200 response/);
    const down = async (): Promise<LiveResponse> => {
      throw new Error('connection refused');
    };
    const b = await runCollection([saved('Down', 'listCampsites'), saved('Never', 'listCampsites')], context({ send: down, bail: true }));
    expect(b.steps).toHaveLength(1);
    expect(b.steps[0]).toMatchObject({ ok: false, status: 0, error: 'connection refused' });
    const c = await runCollection([{ ...saved('Gone', 'listCampsites'), opId: 'nope' }], context());
    expect(c.steps[0].error).toMatch(/no endpoint/);
  });

  it('keeps checks and captures through export and import', async () => {
    const request = saved('Book', 'createReservation', {}, { checks: checksFrom({ status: 201 } as LiveResponse), captures: [{ path: 'id', name: 'rid' }] });
    const file = exportCollection(model.title, [request], model.operations);
    const { added } = importFromText(JSON.stringify(file), model.operations);
    expect(added[0].checks).toEqual([{ type: 'status', equals: 201 }, { type: 'spec' }]);
    expect(added[0].captures).toEqual([{ path: 'id', name: 'rid' }]);
    const steps: string[] = [];
    await runCollection(added, context({ onStep: (step: { name: string }, i: number) => steps.push(`${i}:${step.name}`) }));
    expect(steps).toEqual(['0:Book']);
  });
});
