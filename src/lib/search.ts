import { CIRCULAR, type ApiModel, type Schema } from './openapi';

/**
 * Full-text search over the whole reference: endpoint names, paths and
 * descriptions, their parameters and body fields, and the named schemas with
 * their properties.
 */

export interface SearchItem {
  kind: 'operation' | 'schema' | 'page';
  /** Id of the section to navigate to. */
  sectionId: string;
  title: string;
  /** Second line: the path for endpoints, the type for schemas. */
  subtitle: string;
  method?: string;
  /** Shown instead of the method for non-HTTP formats. */
  verb?: string;
  group: string;
  /** Lower-cased primary texts. */
  titleText: string;
  pathText: string;
  /** Everything else that can match, with a label saying what it is. */
  details: { label: string; text: string; lower: string; weight: number }[];
}

export interface SearchHit {
  item: SearchItem;
  score: number;
  /** Where the query matched, when it was not in the title or path. */
  context?: { label: string; excerpt: string };
}

const MAX_FIELDS = 80;

/** A schema's description plus its allowed values, as searchable text. */
function describeSchema(schema: Schema | undefined, description?: string): string {
  const text = description ?? (typeof schema?.description === 'string' ? schema.description : '');
  const values = Array.isArray(schema?.enum) ? schema.enum : Array.isArray(schema?.items?.enum) ? schema.items.enum : null;
  return [text, values ? `one of ${values.join(', ')}` : ''].filter(Boolean).join(' · ');
}

/** Property names and descriptions reachable from a schema, a few levels deep. */
function collectFields(schema: Schema | undefined, out: Map<string, string>, depth = 0): void {
  if (!schema || typeof schema !== 'object' || schema[CIRCULAR] || depth > 3 || out.size >= MAX_FIELDS) return;
  for (const part of [...(schema.allOf ?? []), ...(schema.oneOf ?? []), ...(schema.anyOf ?? [])]) collectFields(part, out, depth + 1);
  if (schema.items) collectFields(schema.items, out, depth);
  for (const [name, prop] of Object.entries<Schema>(schema.properties ?? {})) {
    if (out.size >= MAX_FIELDS) return;
    if (!out.has(name)) out.set(name, describeSchema(prop));
    collectFields(prop, out, depth + 1);
  }
}

const detail = (label: string, text: string | undefined, weight: number) =>
  text?.trim() ? [{ label, text: text.trim(), lower: text.trim().toLowerCase(), weight }] : [];

/** A Markdown guide page shown before the endpoints. */
export interface GuidePage {
  title: string;
  slug: string;
  markdown: string;
}

export function buildSearchIndex(model: ApiModel, includeSchemas = true, pages: GuidePage[] = []): SearchItem[] {
  const items: SearchItem[] = [];

  for (const page of pages) {
    items.push({
      kind: 'page',
      sectionId: `page-${page.slug}`,
      title: page.title,
      subtitle: 'Guide',
      group: 'Guides',
      titleText: page.title.toLowerCase(),
      pathText: '',
      // One searchable entry per paragraph, so the excerpt shows the right passage.
      details: page.markdown.split(/\n\s*\n/).flatMap((block) => detail('text', block.replace(/[#*`>|]/g, '').replace(/\s+/g, ' '), 1)),
    });
  }

  for (const op of model.operations) {
    const fields = new Map<string, string>();
    for (const media of op.requestBody?.content ?? []) collectFields(media.schema, fields);
    for (const response of op.responses) for (const media of response.content) collectFields(media.schema, fields);
    const title = op.summary || op.operationId || op.path;
    items.push({
      kind: 'operation',
      sectionId: `op-${op.id}`,
      title,
      subtitle: op.path,
      method: op.method,
      verb: op.verb,
      group: op.kind === 'webhook' ? 'Webhooks' : op.tags[0],
      titleText: title.toLowerCase(),
      pathText: `${op.method} ${op.path} ${op.operationId ?? ''}`.toLowerCase(),
      details: [
        ...detail('description', op.description, 1),
        ...detail('tag', op.tags.join(' '), 1),
        ...op.parameters.flatMap((p) => {
          const about = describeSchema(p.schema, p.description);
          return detail('parameter', about ? `${p.name} — ${about}` : p.name, 3);
        }),
        ...[...fields].flatMap(([name, text]) => detail('field', text ? `${name} — ${text}` : name, 2)),
        ...op.responses.flatMap((r) => detail(`${r.status} response`, r.description, 1)),
      ],
    });
  }

  if (includeSchemas) {
    for (const entry of model.schemas) {
      const fields = new Map<string, string>();
      collectFields(entry.schema, fields);
      const enumValues = Array.isArray(entry.schema.enum) ? entry.schema.enum.join(', ') : undefined;
      items.push({
        kind: 'schema',
        sectionId: `schema-${entry.slug}`,
        title: entry.name,
        subtitle: 'Schema',
        group: 'Schemas',
        titleText: entry.name.toLowerCase(),
        pathText: '',
        details: [
          ...detail('description', entry.schema.description, 1),
          ...detail('values', enumValues, 2),
          ...[...fields].flatMap(([name, text]) => detail('field', text ? `${name} — ${text}` : name, 3)),
        ],
      });
    }
  }
  return items;
}

function excerpt(text: string, at: number, length: number): string {
  const start = Math.max(0, at - 36);
  const end = Math.min(text.length, at + length + 60);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ')}${end < text.length ? '…' : ''}`;
}

export function searchIndex(index: SearchItem[], query: string, limit = 50): SearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return index.filter((i) => i.kind === 'operation').slice(0, limit).map((item) => ({ item, score: 0 }));

  const hits: SearchHit[] = [];
  for (const item of index) {
    let score = 0;
    let context: SearchHit['context'];
    let contextWeight = 0;
    let matchedAll = true;

    for (const word of words) {
      let best = 0;
      if (item.titleText.startsWith(word)) best = 12;
      else if (item.titleText.includes(word)) best = 10;
      else if (item.pathText.includes(word)) best = 8;
      for (const d of item.details) {
        const at = d.lower.indexOf(word);
        if (at < 0) continue;
        // A field or parameter whose name starts with the word beats a mention in prose.
        const weight = d.weight * 2 + (at === 0 ? 1 : 0);
        if (weight > best) best = weight;
        // Only show a context line when the title and path did not already explain the match.
        const explained = item.titleText.includes(word) || item.pathText.includes(word);
        if (!explained && weight > contextWeight) {
          contextWeight = weight;
          context = { label: d.label, excerpt: excerpt(d.text, at, word.length) };
        }
      }
      if (!best) {
        matchedAll = false;
        break;
      }
      score += best;
    }
    if (matchedAll) hits.push({ item, score, context });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
