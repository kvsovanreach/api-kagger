import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, parseSpec } from '../src/lib/openapi';

const text = readFileSync(new URL('./fixtures/swagger2.json', import.meta.url), 'utf8');
const doc = parseSpec(text);
const model = buildModel(doc, 'https://docs.example/');
const op = (id: string) => model.operations.find((o) => o.operationId === id)!;

describe('Swagger 2.0 conversion', () => {
  it('is converted on load and labelled', () => {
    expect(doc.openapi).toBe('3.0.3');
    expect(model.specVersion).toBe('Swagger 2.0');
    expect(model.title).toBe('Library API');
    expect(model.operations).toHaveLength(5);
  });

  it('builds servers from schemes, host and basePath', () => {
    expect(model.servers.map((s) => s.url)).toEqual(['https://library.example/api', 'http://library.example/api']);
  });

  it('falls back to basePath when there is no host', () => {
    const local = buildModel(parseSpec(JSON.stringify({ swagger: '2.0', info: {}, basePath: '/v1', paths: {} })), 'https://docs.example/x/');
    expect(local.servers[0].url).toBe('https://docs.example/v1');
  });

  it('nests parameter types under schema, including shared and path-level ones', () => {
    const list = op('listBooks');
    expect(list.parameters.map((p) => p.name)).toEqual(['limit', 'genre']);
    expect(list.parameters[0].schema).toMatchObject({ type: 'integer', default: 20, maximum: 100 });
    expect(list.parameters[1].schema).toMatchObject({ type: 'array', items: { type: 'string' } });
    const get = op('getBook');
    expect(get.parameters[0]).toMatchObject({ name: 'bookId', in: 'path', required: true, schema: { type: 'integer', format: 'int64' } });
  });

  it('turns a body parameter into a request body for every consumed type', () => {
    const body = op('addBook').requestBody!;
    expect(body.required).toBe(true);
    expect(body.content.map((m) => m.contentType)).toEqual(['application/json', 'application/xml']);
    expect(body.content[0].schema!.properties.title).toEqual({ type: 'string' });
  });

  it('turns formData into a form body, with files as binary strings', () => {
    const upload = op('uploadCover').requestBody!;
    expect(upload.content[0].contentType).toBe('multipart/form-data');
    expect(upload.content[0].schema).toMatchObject({
      type: 'object',
      required: ['image'],
      properties: { image: { type: 'string', format: 'binary' }, caption: { type: 'string', description: 'Alt text.' } },
    });
    expect(op('uploadCover').parameters.map((p) => p.in)).toEqual(['path']);
    expect(op('login').requestBody!.content[0].contentType).toBe('application/x-www-form-urlencoded');
  });

  it('converts responses, examples and shared responses', () => {
    const ok = op('listBooks').responses[0];
    expect(ok.content[0]).toMatchObject({ contentType: 'application/json', example: [{ id: 1, title: 'Dune' }] });
    expect(ok.content[0].schema!.items.properties.id).toMatchObject({ type: 'integer' });
    const notFound = op('getBook').responses.find((r) => r.status === '404')!;
    expect(notFound.description).toBe('No such book.');
    expect(notFound.content[0].schema!.properties.message).toEqual({ type: 'string' });
    expect(op('login').responses[0].content[0].schema).toMatchObject({ type: 'string', format: 'binary' });
  });

  it('rewrites references and schema keywords, keeping cycles safe', () => {
    const book = op('getBook').responses[0].content[0].schema!;
    expect(book.properties.subtitle).toEqual({ type: 'string', nullable: true });
    expect(book.properties.author.properties.name).toEqual({ type: 'string' });
    expect(book.properties.author.properties.books.items['x-kagger-circular']).toBe(true);
  });

  it('converts security schemes and requirements', () => {
    expect(model.securitySchemes).toEqual([
      expect.objectContaining({ key: 'basicAuth', type: 'http', scheme: 'basic' }),
      expect.objectContaining({ key: 'key', type: 'apiKey', in: 'header', name: 'X-Key' }),
      expect.objectContaining({ key: 'oauth', type: 'oauth2' }),
    ]);
    expect(doc.components.securitySchemes.oauth.flows.authorizationCode).toMatchObject({
      authorizationUrl: 'https://library.example/oauth/authorize',
      tokenUrl: 'https://library.example/oauth/token',
    });
    expect(op('listBooks').security).toEqual([['key']]);
    expect(op('getBook').security).toEqual([]);
  });

  it('rejects other Swagger versions', () => {
    expect(() => parseSpec('{"swagger":"1.2"}')).toThrow(/not supported/);
  });
});
