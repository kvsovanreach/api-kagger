import { describe, expect, it } from 'vitest';
import { caretContext, describeParseError, firstJsonError, presentKeys, schemaAt, suggest } from '../src/lib/jsonAssist';
import { validateSchema } from '../src/lib/validate';

const schema = {
  type: 'object',
  required: ['campsite_id', 'guests'],
  properties: {
    id: { type: 'string', readOnly: true },
    campsite_id: { type: 'string' },
    guests: { type: 'integer' },
    notes: { type: 'string' },
    payment: { oneOf: [{ type: 'object', properties: { token: { type: 'string' } } }, { type: 'object', properties: { billing_email: { type: 'string' } } }] },
    tags: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, weight: { type: 'number' } } } },
  },
};
/** `|` marks the caret. */
const at = (text: string) => caretContext(text.replace('|', ''), text.indexOf('|'));
const names = (text: string) => suggest(schema, at(text)).map((s) => s.name);

describe('caretContext', () => {
  it('knows when a property name is expected', () => {
    expect(at('{|')).toMatchObject({ inKey: true, partial: '', path: [] });
    expect(at('{"no|')).toMatchObject({ inKey: true, partial: 'no', start: 1 });
    expect(at('{"a": 1, |')).toMatchObject({ inKey: true });
    expect(at('{"a": 1, no|')).toMatchObject({ inKey: true, partial: 'no' });
    expect(at('{"a": |')).toMatchObject({ inKey: false });
    expect(at('{"a": "va|')).toMatchObject({ inKey: false });
    expect(at('[|')).toMatchObject({ inKey: false });
    expect(at('|')).toMatchObject({ inKey: false });
  });

  it('tracks the path through objects and arrays', () => {
    expect(at('{"payment": {"to|').path).toEqual(['payment']);
    expect(at('{"tags": [{"label": "a"}, {"w|').path).toEqual(['tags', 1]);
    expect(at('{"a": {"b": 1}, "c": {"|').path).toEqual(['c']);
    expect(at('{"note": "has } and , inside", "|').path).toEqual([]);
    expect(at('{"esc\\"aped": {"|').path).toEqual(['esc"aped']);
  });
});

describe('suggest', () => {
  it('offers matching names, required and prefix matches first, never read-only ones', () => {
    expect(names('{|')).toEqual(['campsite_id', 'guests', 'notes', 'payment', 'tags']);
    expect(names('{"t|')).toEqual(['tags', 'campsite_id', 'guests', 'notes', 'payment']);
    expect(names('{"zz|')).toEqual([]);
  });

  it('follows the path into nested objects, variants and array items', () => {
    expect(names('{"payment": {"|')).toEqual(['token', 'billing_email']);
    expect(names('{"tags": [{"|')).toEqual(['label', 'weight']);
    expect(schemaAt(schema, ['tags', 0, 'weight'])).toEqual({ type: 'number' });
    expect(names('{"unknown": {"|')).toEqual([]);
  });

  it('skips names already present and inserts an empty value of the right kind', () => {
    const text = '{"campsite_id": "x", "|"}';
    const context = caretContext(text.replace('|', ''), text.indexOf('|'));
    const items = suggest(schema, context, presentKeys('{"campsite_id": "x"}', []));
    expect(items.map((s) => s.name)).not.toContain('campsite_id');
    const by = Object.fromEntries(suggest(schema, at('{|')).map((s) => [s.name, s]));
    expect(by.notes).toMatchObject({ insert: '"notes": ""', caretBack: 1 });
    expect(by.guests).toMatchObject({ insert: '"guests": ', caretBack: 0 });
    expect(by.tags).toMatchObject({ insert: '"tags": []', caretBack: 1 });
    expect(by.payment.insert).toBe('"payment": ');
  });
});

describe('editor validation', () => {
  it('does not require read-only properties in a request', () => {
    const strict = { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string', readOnly: true }, name: { type: 'string' } } };
    expect(validateSchema({ name: 'x' }, strict, 'request').total).toBe(0);
    expect(validateSchema({ name: 'x' }, strict, 'response').total).toBe(1);
  });

  it('locates the first error by line and column', () => {
    expect(describeParseError('{\n  "a": 1,\n  "b": oops\n}')).toBe('unexpected "o" at line 3, column 8');
    expect(describeParseError('{"a": 1,}')).toBe('unexpected "}" at line 1, column 9');
    expect(describeParseError('{"a": 1} x')).toBe('unexpected "x" at line 1, column 10');
    expect(describeParseError('{"a": [1, 2')).toBe('it ends before the value is complete');
    expect(describeParseError('{"a": "unterminated')).toBe('it ends before the value is complete');
  });

  it('agrees with JSON.parse about what is valid', () => {
    const samples = ['{}', '[]', '{"a":[1,2,{"b":null}],"c":"x\\n\\u00e9","d":-1.5e3,"e":true}', ' "s" ', '0', '01', '{"a" 1}', "{'a':1}", '[1,]', '{"a":1', 'tru', '1.', '"\\x"', ''];
    for (const text of samples) {
      let valid = true;
      try {
        JSON.parse(text);
      } catch {
        valid = false;
      }
      expect([text, firstJsonError(text) < 0]).toEqual([text, valid]);
    }
  });
});
