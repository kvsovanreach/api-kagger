import { describe, expect, it } from 'vitest';
import { claimsOf, maySendTokenTo, rolesFrom } from '../src/lib/login';

const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

describe('docs sign-in', () => {
  it('reads claims from a JWT and nothing from an opaque token', () => {
    expect(claimsOf(jwt({ preferred_username: 'សុខា', exp: 5 }))).toEqual({ preferred_username: 'សុខា', exp: 5 });
    expect(claimsOf('oauth_abc')).toBeNull();
    expect(claimsOf('a.!!!.c')).toBeNull();
    expect(claimsOf(undefined)).toBeNull();
  });

  it('finds roles where Keycloak and others put them', () => {
    const access = { realm_access: { roles: ['support'] }, resource_access: { 'docs.app': { roles: ['editor'] }, other: { roles: ['nope'] } } };
    expect(rolesFrom([access, { groups: ['staff'], roles: 'a b' }], { clientId: 'docs.app' })).toEqual(['support', 'editor', 'a', 'b', 'staff']);
    expect(rolesFrom([{ 'https://acme.dev/roles': ['x'], app: { perms: ['y'] } }], { clientId: 'c', rolesClaim: ['app.perms'] })).toEqual(['y']);
    expect(rolesFrom([null], { clientId: 'c' })).toEqual([]);
  });

  it('only lets the token go to the page\'s origin or a listed one', () => {
    (globalThis as any).location = { origin: 'https://docs.acme.dev', href: 'https://docs.acme.dev/ref' };
    const options = { issuer: 'https://id.acme.dev', clientId: 'c', sendTokenTo: ['https://api.acme.dev/'] };
    expect(maySendTokenTo('/openapi.json', options)).toBe(true);
    expect(maySendTokenTo('https://api.acme.dev/openapi.json', options)).toBe(true);
    expect(maySendTokenTo('https://evil.example/spec.json', options)).toBe(false);
    expect(maySendTokenTo('https://docs.acme.dev.evil.example/x', options)).toBe(false);
    expect(maySendTokenTo('javascript:alert(1)', options)).toBe(false);
    delete (globalThis as any).location;
  });
});
