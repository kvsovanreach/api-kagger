import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bundleExternalRefs } from '../shared/external-refs.mjs';
import { loadModel, parseText } from '../src/lib/openapi';

const root = new URL('./fixtures/multi/openapi.yaml', import.meta.url);
const fromDisk = async (url: string) => readFile(fileURLToPath(url), 'utf8');

describe('external references', () => {
  it('loads a spec split across files', async () => {
    const fetched: string[] = [];
    const model = await loadModel(await fromDisk(root.href), root.href, (url) => {
      fetched.push(url);
      return fromDisk(url);
    });

    // A whole path item in another file.
    const list = model.operations.find((o) => o.operationId === 'listPets')!;
    const pet = list.responses[0].content[0].schema!.items;
    expect(pet.properties.name).toEqual({ type: 'string', example: 'Biscuit' });
    // A local reference inside an external file resolves within that file.
    expect(pet.properties.id).toMatchObject({ type: 'integer', format: 'int64' });
    expect(pet['x-kagger-ref']).toBe('Pet');

    // A whole-file reference, and a parameter from a third file.
    const owner = model.operations.find((o) => o.operationId === 'getOwner')!;
    expect(owner.parameters[0]).toMatchObject({ name: 'ownerId', in: 'path', schema: { type: 'integer' } });
    expect(owner.responses[0].content[0].schema!.properties.name.example).toBe('Sam');

    // Pet → Owner → Pet is a cycle across files; it must terminate.
    expect(pet.properties.owner.properties.pets.items['x-kagger-circular']).toBe(true);

    // Each file is fetched once.
    expect(new Set(fetched).size).toBe(fetched.length);
  });

  it('replaces an unloadable reference with a stub instead of failing', async () => {
    const model = await loadModel(await fromDisk(root.href), root.href, fromDisk);
    const missing = model.operations.find((o) => o.operationId === 'getOwner')!.responses[1].content[0].schema!;
    expect(missing.description).toContain('./schemas/missing.yaml#/Nope');
    expect(missing.$ref).toBeUndefined();
  });

  it('resolves URLs relative to each document and reports what it did', async () => {
    const files: Record<string, string> = {
      'https://a.example/specs/shared/models.json': JSON.stringify({ Thing: { $ref: 'https://b.example/other.json#/Other' } }),
      'https://b.example/other.json': JSON.stringify({ Other: { type: 'string' } }),
    };
    const doc: any = { a: { $ref: 'shared/models.json#/Thing' }, b: { $ref: '#/a' } };
    const result = await bundleExternalRefs(doc, 'https://a.example/specs/api.json', {
      fetchText: async (url) => files[url] ?? Promise.reject(new Error('404')),
      parse: parseText,
    });
    expect(result.documents).toEqual(Object.keys(files));
    expect(result.problems).toEqual([]);
    expect(doc.a.$ref).toBe('#/x-kagger-external/models/Thing');
    expect(doc.b.$ref).toBe('#/a');
    expect(doc['x-kagger-external'].models.Thing.$ref).toBe('#/x-kagger-external/other/Other');
  });

  it('gives same-named files distinct ids and caps the number of documents', async () => {
    const doc: any = { a: { $ref: 'https://x.example/1/pet.yaml' }, b: { $ref: 'https://x.example/2/pet.yaml' } };
    await bundleExternalRefs(doc, 'https://x.example/api.yaml', { fetchText: async () => 'type: string', parse: parseText });
    expect(new Set([doc.a.$ref, doc.b.$ref])).toEqual(new Set(['#/x-kagger-external/pet', '#/x-kagger-external/pet-2']));

    const many: any = { a: { $ref: 'https://x.example/a.yaml' }, b: { $ref: 'https://x.example/b.yaml' } };
    const result = await bundleExternalRefs(many, 'https://x.example/api.yaml', {
      fetchText: async () => 'type: string',
      parse: parseText,
      maxDocuments: 1,
    });
    expect(result.problems).toHaveLength(1);
  });

  it('leaves documents without external references untouched', async () => {
    const doc: any = { a: { $ref: '#/b' }, b: { type: 'string' } };
    await bundleExternalRefs(doc, pathToFileURL('/x.json').href, { fetchText: async () => '', parse: parseText });
    expect(doc).toEqual({ a: { $ref: '#/b' }, b: { type: 'string' } });
  });
});
