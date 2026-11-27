import { memo, useEffect, useState } from 'react';
import type { SchemaEntry } from '../lib/openapi';
import { CopyLinkButton } from './CodeBlock';
import { ChevronIcon } from './Icons';
import { Markdown } from './Markdown';
import { SchemaView } from './SchemaView';

function kindOf(schema: SchemaEntry['schema']): string {
  if (Array.isArray(schema.oneOf)) return 'one of';
  if (Array.isArray(schema.anyOf)) return 'any of';
  if (schema.enum) return 'enum';
  if (schema.type === 'array' || schema.items) return 'array';
  if (schema.properties || schema.allOf || schema.type === 'object') return 'object';
  return Array.isArray(schema.type) ? schema.type.join(' | ') : (schema.type ?? 'any');
}

interface Props {
  entry: SchemaEntry;
  /** Open from the start. Large specs start collapsed to keep the page light. */
  defaultOpen: boolean;
  /** Set when something navigates here, so the section opens to show its target. */
  focused: boolean;
}

/** One named schema in the Schemas part of the reference. */
export const SchemaSection = memo(function SchemaSection({ entry, defaultOpen, focused }: Props) {
  const [open, setOpen] = useState(defaultOpen || focused);
  useEffect(() => {
    if (focused) setOpen(true);
  }, [focused]);
  // A printed reference should include every schema, collapsed or not.
  useEffect(() => {
    const expand = () => setOpen(true);
    window.addEventListener('beforeprint', expand);
    return () => window.removeEventListener('beforeprint', expand);
  }, []);

  const id = `schema-${entry.slug}`;
  const { schema } = entry;
  // SchemaView shows the description itself for simple types; for structured ones it goes here.
  const structured = Boolean(schema.properties || schema.items || schema.oneOf || schema.anyOf || schema.allOf);

  return (
    <section className={`schema-section ${open ? 'is-open' : ''}`} id={id} data-section={id}>
      <h3 className="schema-heading">
        <button type="button" className="schema-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <ChevronIcon />
          <code>{entry.name}</code>
          <span className="field-type">{kindOf(schema)}</span>
        </button>
        <CopyLinkButton sectionId={id} what="this schema" />
      </h3>
      {open && (
        <div className="schema-section-body">
          {structured && <Markdown source={schema.description} className="field-desc" />}
          <SchemaView schema={schema} />
        </div>
      )}
    </section>
  );
});
