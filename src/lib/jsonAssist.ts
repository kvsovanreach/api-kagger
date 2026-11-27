import { CIRCULAR, type Schema } from './openapi';

/**
 * Helpers for the JSON body editor: where the caret is inside a (possibly
 * unfinished) JSON document, and which property names the schema allows there.
 */

export interface CaretContext {
  /** Keys and indexes from the root down to the object or array holding the caret. */
  path: (string | number)[];
  /** True when the caret is where a property name goes. */
  inKey: boolean;
  /** What has been typed of that name so far (without the opening quote). */
  partial: string;
  /** Offset where the name being typed starts (its opening quote, if there is one). */
  start: number;
}

interface Frame {
  kind: 'object' | 'array';
  key?: string;
  index: number;
  /** In an object: is the next token a property name? */
  expectKey: boolean;
}

/** Scans `text` up to `caret` without requiring it to be valid JSON yet. */
export function caretContext(text: string, caret: number): CaretContext {
  const stack: Frame[] = [];
  let i = 0;
  let inString = false;
  let stringStart = 0;
  let stringIsKey = false;

  while (i < caret) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') {
        inString = false;
        const top = stack[stack.length - 1];
        if (stringIsKey && top) {
          top.key = safeParse(text.slice(stringStart, i + 1)) ?? text.slice(stringStart + 1, i);
          top.expectKey = false;
        }
      }
    } else if (ch === '"') {
      inString = true;
      stringStart = i;
      const top = stack[stack.length - 1];
      stringIsKey = Boolean(top && top.kind === 'object' && top.expectKey);
    } else if (ch === '{') stack.push({ kind: 'object', index: 0, expectKey: true });
    else if (ch === '[') stack.push({ kind: 'array', index: 0, expectKey: false });
    else if (ch === '}' || ch === ']') stack.pop();
    else if (ch === ',') {
      const top = stack[stack.length - 1];
      if (top?.kind === 'object') {
        top.expectKey = true;
        top.key = undefined;
      } else if (top) top.index++;
    }
    i++;
  }

  const top = stack[stack.length - 1];
  // The path to the container: every enclosing frame's key or index, except the innermost's.
  const path = stack.slice(0, -1).map((f) => (f.kind === 'object' ? (f.key ?? '') : f.index));
  if (!top || top.kind !== 'object') return { path, inKey: false, partial: '', start: caret };
  if (inString && stringIsKey) return { path, inKey: true, partial: text.slice(stringStart + 1, caret), start: stringStart };
  if (!inString && top.expectKey) {
    // Between tokens, allow a bare word being typed without its quote yet.
    const bare = /[A-Za-z_$][\w$-]*$/.exec(text.slice(0, caret))?.[0] ?? '';
    const before = text.slice(0, caret - bare.length).trimEnd();
    if (before.endsWith('{') || before.endsWith(',')) return { path, inKey: true, partial: bare, start: caret - bare.length };
  }
  return { path, inKey: false, partial: '', start: caret };
}

function safeParse(text: string): string | undefined {
  try {
    const value = JSON.parse(text);
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Every property a schema can have at this level, across allOf/oneOf/anyOf. */
function propertiesOf(schema: Schema | undefined, depth = 0): Record<string, Schema> {
  if (!schema || typeof schema !== 'object' || schema[CIRCULAR] || depth > 6) return {};
  const out: Record<string, Schema> = {};
  for (const part of [...(schema.allOf ?? []), ...(schema.oneOf ?? []), ...(schema.anyOf ?? [])]) {
    Object.assign(out, propertiesOf(part, depth + 1));
  }
  return Object.assign(out, schema.properties ?? {});
}

/** The schema that applies at `path` inside a document described by `root`. */
export function schemaAt(root: Schema | undefined, path: (string | number)[]): Schema | undefined {
  let current = root;
  for (const step of path) {
    if (!current) return undefined;
    if (typeof step === 'number') {
      const items = current.items ?? [...(current.allOf ?? []), ...(current.oneOf ?? []), ...(current.anyOf ?? [])].find((s) => s?.items)?.items;
      current = items;
    } else {
      current = propertiesOf(current)[step] ?? (typeof current.additionalProperties === 'object' ? current.additionalProperties : undefined);
    }
  }
  return current;
}

export interface Suggestion {
  name: string;
  /** Short type label, e.g. `string` or `object`. */
  type: string;
  required: boolean;
  /** Text to insert: the quoted name, a colon, and an empty value of the right kind. */
  insert: string;
  /** How far before the end of `insert` the caret should land (inside `""`, `{}` or `[]`). */
  caretBack: number;
}

function typeOf(schema: Schema): string {
  const type = Array.isArray(schema.type) ? schema.type.find((t: string) => t !== 'null') : schema.type;
  if (type) return type;
  if (schema.properties || schema.allOf) return 'object';
  if (schema.items) return 'array';
  if (schema.enum) return typeof schema.enum[0];
  return 'any';
}

/** Property names that fit at the caret, best matches first, minus the ones already written. */
export function suggest(root: Schema | undefined, context: CaretContext, present: ReadonlySet<string> = new Set()): Suggestion[] {
  if (!context.inKey) return [];
  const container = schemaAt(root, context.path);
  const properties = propertiesOf(container);
  const required: string[] = Array.isArray(container?.required) ? container.required : [];
  const query = context.partial.toLowerCase();
  return Object.entries(properties)
    .filter(([name, schema]) => !present.has(name) && !schema?.readOnly && name.toLowerCase().includes(query))
    .map(([name, schema]) => {
      const type = typeOf(schema ?? {});
      const empty = type === 'string' ? '""' : type === 'object' ? '{}' : type === 'array' ? '[]' : '';
      return { name, type, required: required.includes(name), insert: `${JSON.stringify(name)}: ${empty}`, caretBack: empty ? 1 : 0 };
    })
    .sort((a, b) => {
      const rank = (s: Suggestion) => (s.name.toLowerCase().startsWith(query) ? 0 : 1) + (s.required ? 0 : 0.5);
      return rank(a) - rank(b);
    });
}

/** Keys already present in the object at `path`, when the document parses. */
export function presentKeys(text: string, path: (string | number)[]): Set<string> {
  try {
    let node: unknown = JSON.parse(text);
    for (const step of path) node = (node as Record<string | number, unknown>)?.[step];
    return new Set(node && typeof node === 'object' && !Array.isArray(node) ? Object.keys(node) : []);
  } catch {
    return new Set();
  }
}

/**
 * Offset of the first character that makes `text` invalid JSON, or -1 when it
 * is valid. JSON.parse no longer reports a position in every browser, so this
 * walks the grammar itself.
 */
export function firstJsonError(text: string): number {
  let i = 0;
  const ws = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  const fail = (at: number) => {
    throw at;
  };
  const literal = (word: string) => (text.startsWith(word, i) ? (i += word.length) : fail(i));
  const string = () => {
    i++; // opening quote
    for (; ; i++) {
      if (i >= text.length) fail(i);
      const ch = text[i];
      if (ch === '"') return void i++;
      if (ch === '\n') fail(i);
      if (ch === '\\') {
        i++;
        if (!/["\\/bfnrtu]/.test(text[i] ?? '')) fail(i);
        if (text[i] === 'u' && !/^[0-9a-fA-F]{4}$/.test(text.slice(i + 1, i + 5))) fail(i);
      }
    }
  };
  const value = (): void => {
    ws();
    const ch = text[i];
    if (ch === '{' || ch === '[') {
      const close = ch === '{' ? '}' : ']';
      i++;
      ws();
      if (text[i] === close) return void i++;
      for (;;) {
        if (ch === '{') {
          ws();
          if (text[i] !== '"') fail(i);
          string();
          ws();
          if (text[i] !== ':') fail(i);
          i++;
        }
        value();
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === close) return void i++;
        fail(i);
      }
    }
    if (ch === '"') return string();
    if (ch === 't') return void literal('true');
    if (ch === 'f') return void literal('false');
    if (ch === 'n') return void literal('null');
    const number = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!number) fail(i);
    i += number![0].length;
  };
  try {
    value();
    ws();
    return i < text.length ? i : -1;
  } catch (at) {
    return typeof at === 'number' ? at : text.length;
  }
}

/** Says what is wrong with invalid JSON and where, as a 1-based line and column. */
export function describeParseError(text: string): string {
  const at = firstJsonError(text);
  if (at < 0) return 'Invalid JSON';
  if (at >= text.trimEnd().length) return 'it ends before the value is complete';
  const before = text.slice(0, at);
  const line = before.split('\n').length;
  const column = before.length - before.lastIndexOf('\n');
  return `unexpected ${JSON.stringify(text[at])} at line ${line}, column ${column}`;
}
