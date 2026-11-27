import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exportCollection, fromPostman, importFromText, matchOperation, newRequest, parseCurl } from '../src/lib/collection';
import { buildModel, parseSpec } from '../src/lib/openapi';

const model = buildModel(parseSpec(readFileSync(new URL('../public/sample.yaml', import.meta.url), 'utf8')), 'https://x.example/');
const ops = model.operations;

describe('matchOperation', () => {
  it('matches by method and path, ignoring the server prefix', () => {
    expect(matchOperation(ops, 'GET', 'https://api.trailhead.example/v1/campsites/cs_1')).toMatchObject({ op: { operationId: 'getCampsite' }, pathValues: { campsiteId: 'cs_1' } });
    expect(matchOperation(ops, 'delete', '/mock/v1/reservations/rs%201')!.pathValues).toEqual({ reservationId: 'rs 1' });
    expect(matchOperation(ops, 'GET', '{{baseUrl}}/reservations?status=pending')!.op.operationId).toBe('listReservations');
    expect(matchOperation(ops, 'GET', 'https://x/nothing/here')).toBeNull();
    expect(matchOperation(ops, 'PUT', '/campsites/cs_1')).toBeNull();
  });

  it('prefers the most specific template', () => {
    expect(matchOperation(ops, 'GET', '/v1/campsites/cs_1/photo')!.op.operationId).toBe('getCampsitePhoto');
    expect(matchOperation(ops, 'GET', '/guests/me')!.op.operationId).toBe('getCurrentGuest');
    expect(matchOperation(ops, 'GET', '/reservations/rs_1/receipt')!.op.operationId).toBe('downloadReceipt');
  });
});

describe('parseCurl', () => {
  it('reads method, URL, headers and body, with shell quoting', () => {
    expect(parseCurl(`curl -X POST 'https://api.x/v1/reservations?dry=1' \\\n  -H 'Content-Type: application/json' -H "X-Note: it's \\"fine\\"" \\\n  -d '{"guests": 2}'`)).toEqual({
      name: '',
      method: 'POST',
      url: 'https://api.x/v1/reservations?dry=1',
      headers: [['Content-Type', 'application/json'], ['X-Note', 'it\'s "fine"']],
      body: '{"guests": 2}',
    });
  });

  it('infers the method and handles other flag styles', () => {
    expect(parseCurl('curl https://x/campsites')!.method).toBe('GET');
    expect(parseCurl('curl https://x/reservations --data-raw \'{}\'')!.method).toBe('POST');
    expect(parseCurl('curl -XPATCH https://x/r/1 --json \'{"a":1}\'')).toMatchObject({ method: 'PATCH', headers: [['Content-Type', 'application/json']] });
    expect(parseCurl("curl 'https://x/r' -u user:pass -o out.json --compressed -H 'A: b'")).toMatchObject({ url: 'https://x/r', headers: [['A', 'b']] });
    expect(parseCurl("curl 'https://x/r' --data-raw $'line1\\nline2'")!.body).toBe('line1\nline2');
    expect(parseCurl('wget https://x')).toBeNull();
    expect(parseCurl('curl --help')).toBeNull();
  });
});

describe('importFromText', () => {
  it('imports a cURL command into the matching endpoint', () => {
    const { added, skipped } = importFromText(`curl -X POST 'https://api.trailhead.example/v1/reservations' -H 'Authorization: Bearer secret' -H 'Idempotency-Key: abc' -H 'Content-Type: application/json' -d '{"campsite_id":"cs_1","guests":2}'`, ops);
    expect(skipped).toEqual([]);
    expect(added).toHaveLength(1);
    expect(added[0].name).toBe('Create a reservation (imported)');
    expect(added[0].values).toEqual({ params: { 'header:Idempotency-Key': 'abc' }, contentType: 'application/json', body: '{\n  "campsite_id": "cs_1",\n  "guests": 2\n}', form: {} });
    // Credentials are not copied into saved requests.
    expect(JSON.stringify(added[0])).not.toContain('secret');
  });

  it('imports several cURL commands and reports the ones with no endpoint', () => {
    const { added, skipped } = importFromText("curl 'https://x/v1/campsites?region=north&limit=5'\ncurl -X DELETE https://x/v1/unknown/1", ops);
    expect(added.map((r) => r.values.params)).toEqual([{ 'query:region': 'north', 'query:limit': '5' }]);
    expect(skipped).toEqual(['DELETE https://x/v1/unknown/1']);
  });

  it('imports a Postman collection, including folders, path variables and {{variables}}', () => {
    const postman = {
      info: { schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [
        { name: 'Campsites', item: [{ name: 'One', request: { method: 'GET', url: { raw: '{{baseUrl}}/campsites/:campsiteId', variable: [{ key: 'campsiteId', value: 'cs_lakeshore' }] } } }] },
        { name: 'Book', request: { method: 'POST', header: [{ key: 'Idempotency-Key', value: '{{key}}' }, { key: 'X-Off', value: '1', disabled: true }], url: '{{baseUrl}}/reservations', body: { mode: 'raw', raw: '{"guests": 3}' } } },
        { name: 'Cancel', request: { method: 'DELETE', url: { raw: '{{baseUrl}}/reservations/:reservationId' } } },
        { name: 'Elsewhere', request: 'https://other.example/thing' },
      ],
    };
    expect(fromPostman(postman).map((r) => r.name)).toEqual(['Campsites / One', 'Book', 'Cancel', 'Elsewhere']);
    const { added, skipped } = importFromText(JSON.stringify(postman), ops);
    expect(added.map((r) => [r.name, r.values.params])).toEqual([
      ['Campsites / One', { 'path:campsiteId': 'cs_lakeshore' }],
      ['Book', { 'header:Idempotency-Key': '{{key}}' }],
      ['Cancel', { 'path:reservationId': '{{reservationId}}' }],
    ]);
    expect(skipped).toEqual(['GET https://other.example/thing']);
  });

  it('round-trips its own export by method and path', () => {
    const create = ops.find((o) => o.operationId === 'createReservation')!;
    const saved = [newRequest('Book two nights', create.id, { params: {}, body: '{"guests":2}', contentType: 'application/json', form: {} }), newRequest('Gone', 'no-such-op', { params: {}, body: '', contentType: null, form: {} })];
    const file = exportCollection(model.title, saved, ops);
    expect(file.requests).toEqual([{ name: 'Book two nights', method: 'post', path: '/reservations', values: saved[0].values }]);
    const { added } = importFromText(JSON.stringify(file), ops);
    expect(added.map((r) => [r.name, r.opId, r.values.body])).toEqual([['Book two nights', create.id, '{"guests":2}']]);
  });

  it('explains what it cannot read', () => {
    expect(() => importFromText('', ops)).toThrow(/nothing to import/);
    expect(() => importFromText('{"hello": 1}', ops)).toThrow(/neither a Kagger export nor a Postman/);
    expect(() => importFromText('{oops', ops)).toThrow(/could not be parsed/);
    expect(() => importFromText('GET /campsites', ops)).toThrow(/Paste a cURL command/);
  });
});
