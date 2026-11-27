import { createContext, memo, useContext, useState } from 'react';
import { onTabListKeyDown } from '../lib/a11y';
import { useT } from '../lib/i18n';
import { CIRCULAR, REF_NAME, type Schema } from '../lib/openapi';
import { ChevronIcon } from './Icons';
import { Markdown } from './Markdown';

/** Named schemas that have their own section, as name → section id. Field types link to them. */
export const SchemaLinks = createContext<ReadonlyMap<string, string>>(new Map());

/** A schema's type, with the model name linked to its section when it has one. */
function TypeLabel({ schema }: { schema: Schema | undefined }) {
  const links = useContext(SchemaLinks);
  const label = typeLabel(schema);
  const name = label.replace(/(\[\])+$/, '');
  const target = links.get(name);
  if (!target) return <>{label}</>;
  return (
    <>
      <a className="type-link" href={`#${target}`}>
        {name}
      </a>
      {label.slice(name.length)}
    </>
  );
}

/** Folds `allOf` parts into a single object schema so it reads as one shape. */
function flatten(schema: Schema | undefined): Schema {
  if (!schema || typeof schema !== 'object') return {};
  if (!Array.isArray(schema.allOf)) return schema;
  const { allOf, ...rest } = schema;
  const merged: Schema = { ...rest, properties: { ...(rest.properties ?? {}) }, required: [...(rest.required ?? [])] };
  for (const raw of allOf) {
    const part = flatten(raw);
    for (const [k, v] of Object.entries(part)) {
      if (k === 'properties') Object.assign(merged.properties, v);
      else if (k === 'required' && Array.isArray(v)) merged.required.push(...v);
      else if (k !== REF_NAME && merged[k] === undefined) merged[k] = v;
    }
  }
  if (!Object.keys(merged.properties).length) delete merged.properties;
  return merged;
}

const variantsOf = (s: Schema): Schema[] | undefined =>
  Array.isArray(s.oneOf) ? s.oneOf : Array.isArray(s.anyOf) ? s.anyOf : undefined;

export function typeLabel(input: Schema | undefined): string {
  const s = flatten(input);
  if (s[CIRCULAR]) return String(s[REF_NAME] ?? 'object');
  if (variantsOf(s)) return s[REF_NAME] ?? (s.oneOf ? 'one of' : 'any of');
  const type = Array.isArray(s.type) ? s.type.join(' | ') : s.type;
  if (type === 'array' || s.items) return `${typeLabel(s.items)}[]`;
  if (s.properties || type === 'object' || s.additionalProperties) return s[REF_NAME] ?? 'object';
  if (type) return s.nullable ? `${type} | null` : type;
  if (s.enum) return 'enum';
  if (s.const !== undefined) return 'const';
  return 'any';
}

function hasChildren(input: Schema | undefined): boolean {
  const s = flatten(input);
  if (s[CIRCULAR]) return false;
  if (variantsOf(s)) return true;
  if (s.type === 'array' || s.items) return hasChildren(s.items);
  return Boolean(
    (s.properties && Object.keys(s.properties).length) ||
      (s.additionalProperties && typeof s.additionalProperties === 'object'),
  );
}

const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

function Constraints({ schema }: { schema: Schema }) {
  // For arrays, the interesting constraints usually live on the items.
  const s = schema.type === 'array' && schema.items && !schema.enum ? { ...flatten(schema.items), ...schema } : schema;
  const facts: [string, string][] = [];
  if (s.default !== undefined) facts.push(['default', show(s.default)]);
  if (s.minimum !== undefined) facts.push(['min', show(s.minimum)]);
  if (s.maximum !== undefined) facts.push(['max', show(s.maximum)]);
  if (s.minLength !== undefined) facts.push(['min length', show(s.minLength)]);
  if (s.maxLength !== undefined) facts.push(['max length', show(s.maxLength)]);
  if (schema.minItems !== undefined) facts.push(['min items', show(schema.minItems)]);
  if (schema.maxItems !== undefined) facts.push(['max items', show(schema.maxItems)]);
  if (s.pattern) facts.push(['pattern', String(s.pattern)]);
  if (s.const !== undefined) facts.push(['value', show(s.const)]);
  const values: unknown[] | undefined = Array.isArray(s.enum) ? s.enum : undefined;

  if (!facts.length && !values) return null;
  return (
    <div className="constraints">
      {values && (
        <div className="constraint">
          <span className="constraint-label">{values.length === 1 ? 'value' : 'one of'}</span>
          {values.map((v, i) => (
            <code key={i} className="chip">
              {show(v)}
            </code>
          ))}
        </div>
      )}
      {facts.map(([label, value]) => (
        <div className="constraint" key={label}>
          <span className="constraint-label">{label}</span>
          <code className="chip">{value}</code>
        </div>
      ))}
    </div>
  );
}

interface FieldProps {
  name: string;
  schema: Schema;
  required?: boolean;
  depth: number;
  /** Extra text shown after the type, e.g. "in query". */
  note?: string;
}

export function Field({ name, schema: input, required, depth, note }: FieldProps) {
  const schema = flatten(input);
  const nested = hasChildren(schema);
  const t = useT();
  const [open, setOpen] = useState(false);
  const format = schema.format ?? (schema.type === 'array' ? flatten(schema.items).format : undefined);

  return (
    <div className={`field ${schema.deprecated ? 'is-deprecated' : ''}`}>
      <div className="field-head">
        <code className="field-name">{name}</code>
        <span className="field-type">
          <TypeLabel schema={schema} />
          {format && <span className="field-format"> · {format}</span>}
        </span>
        {required && <span className="flag flag-required">{t('required')}</span>}
        {schema.readOnly && <span className="flag">{t('read-only')}</span>}
        {schema.writeOnly && <span className="flag">{t('write-only')}</span>}
        {schema.deprecated && <span className="flag flag-warn">{t('deprecated')}</span>}
        {note && <span className="field-note">{note}</span>}
      </div>
      <Markdown source={schema.description} className="field-desc" />
      <Constraints schema={schema} />
      {schema[CIRCULAR] && <p className="field-recursive">Same shape as {String(schema[REF_NAME])} above.</p>}
      {nested && (
        <>
          <button
            type="button"
            className={`expander ${open ? 'is-open' : ''}`}
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
          >
            <ChevronIcon />
            {t(`${open ? 'Hide' : 'Show'} ${schema.type === 'array' || schema.items ? 'item fields' : 'fields'}`)}
          </button>
          {open && (
            <div className="field-children">
              <SchemaBody schema={schema} depth={depth + 1} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Variants({ variants, depth }: { variants: Schema[]; depth: number }) {
  const [index, setIndex] = useState(0);
  const current = variants[Math.min(index, variants.length - 1)];
  return (
    <div className="variants">
      <div
        className="variant-tabs"
        role="tablist"
        aria-label="Variants"
        onKeyDown={(e) => onTabListKeyDown(e, variants.length, index, setIndex)}
      >
        {variants.map((v, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={i === index}
            tabIndex={i === index ? 0 : -1}
            className={`variant-tab ${i === index ? 'is-active' : ''}`}
            onClick={() => setIndex(i)}
          >
            {v?.title ?? v?.[REF_NAME] ?? typeLabel(v)}
          </button>
        ))}
      </div>
      {hasChildren(current) ? (
        <SchemaBody schema={current} depth={depth} />
      ) : (
        <div className="field">
          <div className="field-head">
            <span className="field-type">{typeLabel(current)}</span>
          </div>
          <Markdown source={current?.description} className="field-desc" />
          <Constraints schema={flatten(current)} />
        </div>
      )}
    </div>
  );
}

function SchemaBody({ schema: input, depth }: { schema: Schema; depth: number }) {
  const schema = flatten(input);
  const variants = variantsOf(schema);
  if (variants) return <Variants variants={variants} depth={depth} />;
  if (schema.type === 'array' || schema.items) return <SchemaBody schema={schema.items ?? {}} depth={depth} />;

  const required: string[] = Array.isArray(schema.required) ? schema.required : [];
  const props = Object.entries<Schema>(schema.properties ?? {});
  const extra = schema.additionalProperties;
  return (
    <div className="fields">
      {props.map(([name, prop]) => (
        <Field key={name} name={name} schema={prop} required={required.includes(name)} depth={depth} />
      ))}
      {extra && typeof extra === 'object' && <Field name="[key: string]" schema={extra} depth={depth} />}
    </div>
  );
}

/** Renders a schema as a readable list of fields. */
export const SchemaView = memo(function SchemaView({ schema: input }: { schema?: Schema }) {
  if (!input) return null;
  const schema = flatten(input);
  const isList = schema.type === 'array' || Boolean(schema.items);
  const label = typeLabel(schema);

  if (!hasChildren(schema)) {
    return (
      <div className="fields">
        <div className="field">
          <div className="field-head">
            <span className="field-type">
              {label}
              {schema.format && <span className="field-format"> · {schema.format}</span>}
            </span>
          </div>
          <Markdown source={schema.description} className="field-desc" />
          <Constraints schema={schema} />
        </div>
      </div>
    );
  }
  return (
    <div className="schema">
      {(isList || variantsOf(schema)) && (
        <p className="schema-lead">
          {isList ? (
            <>
              An array of <code>{typeLabel(schema.items)}</code>, each with:
            </>
          ) : (
            <>{schema.oneOf ? 'Exactly one' : 'Any'} of these shapes:</>
          )}
        </p>
      )}
      <SchemaBody schema={schema} depth={0} />
    </div>
  );
});
