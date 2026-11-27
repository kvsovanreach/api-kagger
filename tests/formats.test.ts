import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, parseSpec } from '../src/lib/openapi';
import { buildRequest, initialValues } from '../src/lib/request';

const load = (name: string) => buildModel(parseSpec(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')), 'https://docs.example/');

describe('AsyncAPI', () => {
  it('reads a 2.x document as channels you publish to and receive from', () => {
    const model = load('asyncapi2.yaml');
    expect(model.specVersion).toBe('AsyncAPI 2.6.0');
    expect(model.servers[0]).toMatchObject({ url: 'mqtt://broker.trailhead.example:8883', description: 'Production broker' });
    expect(model.groups.map((g) => g.name)).toEqual(['Channels']);
    expect(model.operations.map((o) => [o.verb, o.path, o.summary, o.kind])).toEqual([
      ['pub', 'campsites/{campsiteId}/availability', 'Availability', 'webhook'],
      ['sub', 'campsites/{campsiteId}/availability (receive)', 'Availability changed', 'webhook'],
    ]);
    const [publish, subscribe] = model.operations;
    expect(subscribe.requestBody!.content[0]).toMatchObject({ contentType: 'application/json', example: { campsiteId: 'cs_1', free: 3 } });
    expect(subscribe.requestBody!.content[0].schema!.properties.free).toEqual({ type: 'integer' });
    expect(publish.requestBody!.content[0].schema!.oneOf).toHaveLength(2);
    expect(model.schemas.map((s) => s.name)).toEqual(['Availability']);
  });

  it('reads a 3.x document through its operations', () => {
    const model = load('asyncapi3.yaml');
    expect(model.specVersion).toBe('AsyncAPI 3.0.0');
    expect(model.servers[0].url).toBe('kafka://broker.trailhead.example:9092');
    expect(model.operations.map((o) => [o.verb, o.path, o.summary])).toEqual([
      ['sub', 'campsites.availability', 'Availability changed'],
      ['pub', 'campsites.availability (send)', 'Publish to campsites.availability'],
    ]);
    expect(model.operations[0].requestBody!.content[0].schema!.properties.free).toEqual({ type: 'integer' });
  });
});

describe('GraphQL', () => {
  const text = readFileSync(new URL('./fixtures/graphql-introspection.json', import.meta.url), 'utf8');
  const model = buildModel(parseSpec(JSON.stringify({ ...JSON.parse(text), endpoint: 'https://api.example/graphql' })), 'https://docs.example/');
  const op = (id: string) => model.operations.find((o) => o.operationId === id)!;

  it('lists queries and mutations as callable operations, and subscriptions as documentation', () => {
    expect(model.specVersion).toBe('GraphQL');
    expect(model.groups.map((g) => [g.name, g.operations.map((o) => o.summary)])).toEqual([
      ['Queries', ['campsites', 'campsite', 'legacySearch']],
      ['Mutations', ['book']],
      ['Subscriptions', ['availability']],
    ]);
    expect(op('query-campsites')).toMatchObject({ verb: 'query', method: 'post', kind: 'operation', path: 'campsites(region, limit)', requestPath: '' });
    expect(op('query-legacySearch').deprecated).toBe(true);
    expect(op('subscription-availability').kind).toBe('webhook');
  });

  it('writes a runnable query with variables for required arguments', () => {
    const body = op('query-campsite').requestBody!.content[0].example as { query: string; variables: object };
    expect(body.query).toBe('query campsite($id: ID!) {\n  campsite(id: $id) { id name region capacity reservations { id guests } }\n}');
    expect(body.variables).toEqual({ id: 'id' });
    expect((op('query-campsites').requestBody!.content[0].example as { query: string; variables?: object }).variables).toBeUndefined();
    const book = op('mutation-book').requestBody!.content[0].example as { query: string; variables: object };
    expect(book.query).toContain('mutation book($input: BookInput!)');
    expect(book.variables).toEqual({ input: { campsiteId: 'id', guests: 0 } });
  });

  it('sends every operation to the one endpoint', () => {
    const o = op('query-campsites');
    const request = buildRequest(o, model.servers[0].url, initialValues(o), [], {}, false);
    expect(request).toMatchObject({ method: 'POST', url: 'https://api.example/graphql' });
    expect(JSON.parse(request.body!).query).toContain('campsites(region: $region, limit: $limit)');
  });

  it('turns types into schemas, with non-null as required and cycles intact', () => {
    expect(model.schemas.map((s) => s.name)).toEqual(['Campsite', 'Reservation', 'BookInput', 'Region']);
    const campsite = model.schemas[0].schema;
    expect(campsite.required).toEqual(['id', 'name']);
    expect(campsite.properties.name).toMatchObject({ type: 'string', description: 'Display name.' });
    expect(campsite.properties.region.enum).toEqual(['NORTH', 'SOUTH', 'EAST', 'WEST']);
    expect(campsite.properties.reservations.items.properties.campsite['x-kagger-circular']).toBe(true);
    const data = op('query-campsites').responses[0].content[0].schema!.properties.data.properties.campsites;
    expect(data.items['x-kagger-ref']).toBe('Campsite');
    expect(op('query-campsite').description).toContain('- `id: ID!` — The campsite id.');
  });

  it('rejects JSON that is none of the supported formats', () => {
    expect(() => parseSpec('{"hello": 1}')).toThrow(/not an OpenAPI, Swagger 2.0 or AsyncAPI document/);
  });
});
