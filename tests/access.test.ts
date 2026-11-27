import { describe, expect, it } from 'vitest';
import { buildModel, restrictModel } from '../src/lib/openapi';

const ok = { responses: { 200: { description: 'ok' } } };
const doc = {
  openapi: '3.0.3',
  info: { title: 'Team', version: '1' },
  paths: {
    '/tickets': { get: { operationId: 'list', tags: ['Tickets'], ...ok } },
    '/refunds': { post: { operationId: 'refund', tags: ['Money'], 'x-kagger-roles': ['support', 'admin'], 'x-kagger-try-it': false, ...ok } },
    '/users': { delete: { operationId: 'purge', tags: ['Admin'], 'x-kagger-roles': ['admin'], ...ok } },
    '/debug': { get: { operationId: 'debug', tags: ['Admin'], 'x-internal': true, ...ok } },
  },
};
const ids = (m: ReturnType<typeof buildModel>) => m.operations.map((op) => op.operationId).join(',');

describe('restrictModel', () => {
  const model = buildModel(structuredClone(doc), 'https://api.example/');

  it('reads the access fields from the spec', () => {
    const refund = model.operations.find((op) => op.operationId === 'refund')!;
    expect(refund.roles).toEqual(['support', 'admin']);
    expect(refund.tryIt).toBe(false);
    expect(model.operations.find((op) => op.operationId === 'list')!.tryIt).toBe(true);
    expect(model.operations.find((op) => op.operationId === 'debug')!.internal).toBe(true);
  });

  it('hides restricted and internal endpoints by default', () => {
    expect(ids(restrictModel(model, {}))).toBe('list');
  });

  it('shows endpoints that share a role with the page', () => {
    expect(ids(restrictModel(model, { roles: ['support'] }))).toBe('list,refund');
    expect(ids(restrictModel(model, { roles: ['admin'] }))).toBe('list,refund,purge');
  });

  it('shows internal endpoints when asked, and drops empty groups otherwise', () => {
    expect(ids(restrictModel(model, { roles: ['admin'], showInternal: true }))).toBe('list,refund,purge,debug');
    expect(restrictModel(model, {}).groups.map((g) => g.name)).toEqual(['Tickets']);
  });

  it('returns the same model when nothing is hidden', () => {
    const open = buildModel({ openapi: '3.0.3', info: { title: 'Open', version: '1' }, paths: { '/a': { get: ok } } }, 'https://api.example/');
    expect(restrictModel(open, {})).toBe(open);
  });
});
