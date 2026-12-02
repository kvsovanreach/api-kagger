import { describe, expect, it } from 'vitest';
import { bundleExternalRefs } from '../shared/external-refs.mjs';
import { buildModel, parseText } from '../src/lib/openapi';
import { runOAuthFlow } from '../src/lib/oauth';
import { looksCatastrophic, testPattern } from '../src/lib/safeRegex';
import { safeImage, safeLink, safeUrl } from '../src/lib/url';
import { validateSchema } from '../src/lib/validate';

describe('URL guard', () => {
  it('lets web addresses through and refuses script URLs', () => {
    expect(safeUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(safeUrl('/docs/edit')).toBe('http://localhost/docs/edit');
    for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x', 'file:///etc/passwd', '', null, 42]) {
      expect(safeUrl(bad), String(bad)).toBeNull();
    }
  });

  it('allows mail links and image data, but not other data URLs', () => {
    expect(safeLink('mailto:api@example.com')).toBe('mailto:api@example.com');
    expect(safeLink('javascript:alert(1)')).toBeNull();
    expect(safeImage('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(safeImage('data:text/html,<script>1</script>')).toBeNull();
    expect(safeImage('javascript:alert(1)')).toBeNull();
  });
});

describe('OAuth endpoints from the spec', () => {
  const input = { clientId: 'c', clientSecret: '', scopes: [], username: 'u', password: 'p' };

  it('refuses an authorization URL that is a script', async () => {
    await expect(runOAuthFlow({ kind: 'implicit', authorizationUrl: 'javascript:alert(document.domain)', scopes: [] }, input)).rejects.toThrow('not an http(s) address');
    await expect(runOAuthFlow({ kind: 'authorizationCode', authorizationUrl: 'data:text/html,x', tokenUrl: 'https://id.example/token', scopes: [] }, input)).rejects.toThrow('not an http(s) address');
  });

  it('refuses a token URL that is not a web address', async () => {
    await expect(runOAuthFlow({ kind: 'clientCredentials', tokenUrl: 'file:///etc/passwd', scopes: [] }, input)).rejects.toThrow('not an http(s) address');
  });
});

describe('external references and the local disk', () => {
  const io = (files: Record<string, string>, read: string[]) => ({
    parse: parseText,
    fetchText: async (url: string) => {
      read.push(url);
      if (!(url in files)) throw new Error('not found');
      return files[url];
    },
  });

  it('does not let a document from the network reference local files', async () => {
    const read: string[] = [];
    const doc = { openapi: '3.0.3', paths: {}, components: { schemas: { Secret: { $ref: 'file:///etc/passwd' }, Next: { $ref: './next.yaml' } } } };
    const files = { 'https://evil.example/next.yaml': 'Leak:\n  $ref: "file:///home/me/.ssh/id_rsa"\n' };
    const { problems } = await bundleExternalRefs(doc, 'https://evil.example/openapi.yaml', io(files, read));
    expect(read).toEqual(['https://evil.example/next.yaml']);
    expect(problems.filter((p) => p.includes('may not reference local files'))).toHaveLength(2);
    expect(JSON.stringify(doc)).not.toContain('$ref":"file:');
  });

  it('still follows relative files from a document on disk, and refuses other schemes', async () => {
    const read: string[] = [];
    const doc = { openapi: '3.0.3', paths: {}, components: { schemas: { Pet: { $ref: '../shared/pet.yaml' }, Odd: { $ref: 'ftp://files.example/x.yaml' } } } };
    const { documents, problems } = await bundleExternalRefs(doc, 'file:///work/api/openapi.yaml', io({ 'file:///work/shared/pet.yaml': 'type: object\n' }, read));
    expect(documents).toEqual(['file:///work/shared/pet.yaml']);
    expect(problems).toEqual(['Skipped "ftp://files.example/x.yaml": only http(s) and file references are followed.']);
  });

  it('stores a file named __proto__ like any other', async () => {
    const doc: any = { openapi: '3.0.3', paths: {}, components: { schemas: { A: { $ref: './__proto__.yaml' } } } };
    await bundleExternalRefs(doc, 'file:///work/openapi.yaml', io({ 'file:///work/__proto__.yaml': 'type: string\n' }, []));
    expect(({} as any).type).toBeUndefined();
    expect(Object.keys(doc['x-kagger-external'])).toEqual(['__proto__']);
  });

  it('does not resolve a pointer through the prototype chain', () => {
    const model = buildModel({ openapi: '3.0.3', info: { title: 'T', version: '1' }, paths: {}, components: { schemas: { A: { $ref: '#/constructor/prototype' } } } }, 'https://x.example/');
    expect(model.schemas[0].schema.description).toContain('Unresolved reference');
  });
});

describe('patterns from a spec', () => {
  it('recognises expressions that can take exponential time', () => {
    for (const bad of ['(a+)+$', '^(a|a)*$', '(.*a){20}', '([a-zA-Z]+)*', '^(\\w+\\s?)+$', '((ab)*)+', '(x+x+)+y']) expect(looksCatastrophic(bad), bad).toBe(true);
    for (const fine of ['^[a-z]+$', '^\\d{4}-\\d{2}-\\d{2}$', '^(GET|POST)$', '^cs_[a-z0-9_]+$', '(abc)+', '^[^()]+\\(\\w+\\)$', '^(a|b)?c$', '[(+*]+']) expect(looksCatastrophic(fine), fine).toBe(false);
  });

  it('gives no verdict instead of freezing', () => {
    const started = Date.now();
    expect(testPattern('(a+)+$', `${'a'.repeat(40)}!`)).toBeNull();
    expect(testPattern('^[a-z]+$', 'x'.repeat(30_000))).toBeNull();
    expect(testPattern('(', 'x')).toBeNull();
    expect(Date.now() - started).toBeLessThan(200);
    expect(testPattern('^cs_[a-z_]+$', 'cs_pine_ridge')).toBe(true);
    expect(testPattern('^cs_[a-z_]+$', 'Pine')).toBe(false);
  });

  it('is what response validation uses', () => {
    const schema = { type: 'string', pattern: '(a+)+$' };
    const started = Date.now();
    expect(validateSchema(`${'a'.repeat(40)}!`, schema).issues).toEqual([]);
    expect(Date.now() - started).toBeLessThan(200);
    expect(validateSchema('b', { type: 'string', pattern: '^a+$' }).issues).toHaveLength(1);
  });
});
