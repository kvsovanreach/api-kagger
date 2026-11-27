import { CIRCULAR, type Schema } from './openapi';

type Mode = 'request' | 'response';

const STRING_FORMATS: Record<string, string> = {
  'date-time': '2026-01-15T09:30:00Z',
  date: '2026-01-15',
  time: '09:30:00Z',
  email: 'user@example.com',
  uuid: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  uri: 'https://example.com',
  url: 'https://example.com',
  hostname: 'example.com',
  ipv4: '192.0.2.1',
  ipv6: '2001:db8::1',
  byte: 'aGVsbG8=',
  binary: '<binary>',
  password: '********',
};

/** Deepest nesting an example is expanded to. */
const MAX_DEPTH = 6;
/** Most values one example may contain; wide, deep schemas would otherwise explode. */
const MAX_VALUES = 300;

interface Budget {
  left: number;
}

/** Builds a plausible example value for a (dereferenced) schema. */
export function exampleFromSchema(schema: Schema | undefined, mode: Mode = 'response'): unknown {
  return build(schema, mode, 0, { left: MAX_VALUES });
}

function build(schema: Schema | undefined, mode: Mode, depth: number, budget: Budget): unknown {
  if (!schema || typeof schema !== 'object') return null;
  budget.left--;
  if (schema.example !== undefined) return schema.example;
  if (Array.isArray(schema.examples) && schema.examples.length) return schema.examples[0];
  if (schema.default !== undefined) return schema.default;
  if (schema.const !== undefined) return schema.const;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  if (schema[CIRCULAR]) return {};
  const exhausted = depth > MAX_DEPTH || budget.left <= 0;

  if (Array.isArray(schema.allOf)) {
    const merged: Record<string, unknown> = {};
    let sawObject = false;
    for (const part of schema.allOf) {
      const value = build(part, mode, depth + 1, budget);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        Object.assign(merged, value);
        sawObject = true;
      } else if (!sawObject && value !== null) {
        return value;
      }
    }
    if (schema.properties) Object.assign(merged, objectExample(schema, mode, depth, budget));
    return merged;
  }

  const variants = schema.oneOf ?? schema.anyOf;
  if (Array.isArray(variants) && variants.length) return build(variants[0], mode, depth + 1, budget);

  const type = Array.isArray(schema.type) ? schema.type.find((t: string) => t !== 'null') : schema.type;

  if (type === 'object' || schema.properties || schema.additionalProperties) {
    return exhausted ? {} : objectExample(schema, mode, depth, budget);
  }
  if (type === 'array' || schema.items) {
    return exhausted ? [] : [build(schema.items, mode, depth + 1, budget)];
  }
  if (type === 'string') return STRING_FORMATS[schema.format] ?? 'string';
  if (type === 'integer') return typeof schema.minimum === 'number' ? Math.ceil(schema.minimum) : 0;
  if (type === 'number') return typeof schema.minimum === 'number' ? schema.minimum : 0;
  if (type === 'boolean') return true;
  return null;
}

function objectExample(schema: Schema, mode: Mode, depth: number, budget: Budget): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, prop] of Object.entries<Schema>(schema.properties ?? {})) {
    if (mode === 'request' && prop?.readOnly) continue;
    if (mode === 'response' && prop?.writeOnly) continue;
    out[key] = build(prop, mode, depth + 1, budget);
  }
  if (schema.additionalProperties && typeof schema.additionalProperties === 'object' && !schema.properties) {
    out.key = build(schema.additionalProperties, mode, depth + 1, budget);
  }
  return out;
}
