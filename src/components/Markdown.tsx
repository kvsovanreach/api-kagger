import { memo, type ReactNode } from 'react';

/**
 * A small, safe Markdown renderer for spec descriptions. It builds React
 * elements directly (no HTML injection) and covers what API descriptions
 * normally use: paragraphs, headings, lists, code, emphasis and links.
 */

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    if (m[1]) out.push(<code key={key++}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={key++}>{inline(m[2].slice(2, -2))}</strong>);
    else if (m[3]) out.push(<em key={key++}>{inline(m[3].slice(1, -1))}</em>);
    else
      out.push(
        <a key={key++} href={m[5]} target="_blank" rel="noopener noreferrer">
          {m[4]}
        </a>,
      );
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const BULLET = /^\s*[-*+]\s+/;
const ORDERED = /^\s*\d+[.)]\s+/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const FENCE = /^\s*```/;
const DIRECTIVE = /^@([a-z][\w-]*)\s+(.+)$/;
const RULE = /^\s*(-{3,}|\*{3,}|_{3,})\s*$/;
const QUOTE = /^\s*>\s?/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

type Directive = (name: string, argument: string) => ReactNode;

function blocks(source: string, baseLevel: number, directive?: Directive): ReactNode[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  // The author's shallowest heading becomes `baseLevel`, so levels never skip under the page's own headings.
  const levels = lines.map((l) => HEADING.exec(l)?.[1].length ?? 0).filter(Boolean);
  const shallowest = levels.length ? Math.min(...levels) : 1;
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (FENCE.test(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !FENCE.test(lines[i])) code.push(lines[i++]);
      i++;
      out.push(
        <pre key={key++} className="md-pre" tabIndex={0}>
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    // A line such as `@try listPets` hands over to the host, which may render something richer.
    const call = directive ? DIRECTIVE.exec(line) : null;
    if (call) {
      const rendered = directive!(call[1], call[2].trim());
      if (rendered !== null && rendered !== undefined) {
        out.push(<div key={key++}>{rendered}</div>);
        i++;
        continue;
      }
    }
    if (RULE.test(line)) {
      out.push(<hr key={key++} />);
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) quoted.push(lines[i++].replace(QUOTE, ''));
      out.push(<blockquote key={key++}>{blocks(quoted.join('\n'), baseLevel, directive)}</blockquote>);
      continue;
    }
    if (line.includes('|') && TABLE_RULE.test(lines[i + 1] ?? '')) {
      const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push(
        <div className="md-table" key={key++} tabIndex={0} role="region" aria-label="Table">
          <table>
            <thead>
              <tr>
                {head.map((cell, n) => (
                  <th key={n}>{inline(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {head.map((_, n) => (
                    <td key={n}>{inline(row[n] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min(baseLevel + heading[1].length - shallowest, 6);
      const Tag = `h${level}` as 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
      out.push(<Tag key={key++}>{inline(heading[2])}</Tag>);
      i++;
      continue;
    }
    if (BULLET.test(line) || ORDERED.test(line)) {
      const ordered = ORDERED.test(line);
      const marker = ordered ? ORDERED : BULLET;
      const items: string[] = [];
      while (i < lines.length && lines[i].trim()) {
        if (marker.test(lines[i])) items.push(lines[i].replace(marker, ''));
        else if (items.length) items[items.length - 1] += ` ${lines[i].trim()}`;
        i++;
      }
      const List = ordered ? 'ol' : 'ul';
      out.push(
        <List key={key++}>
          {items.map((item, n) => (
            <li key={n}>{inline(item)}</li>
          ))}
        </List>,
      );
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !FENCE.test(lines[i]) &&
      !HEADING.test(lines[i]) &&
      !QUOTE.test(lines[i]) &&
      !RULE.test(lines[i]) &&
      !(lines[i].includes('|') && TABLE_RULE.test(lines[i + 1] ?? '')) &&
      !BULLET.test(lines[i]) &&
      !ORDERED.test(lines[i])
    ) {
      para.push(lines[i].trim());
      i++;
    }
    out.push(<p key={key++}>{inline(para.join(' '))}</p>);
  }
  return out;
}

interface Props {
  source?: string;
  className?: string;
  /** Heading level for the text's top-level headings, one below the heading it sits under. Default 5. */
  headingLevel?: 2 | 3 | 4 | 5 | 6;
  /**
   * Renders lines of the form `@name argument`. Return null to leave a line
   * as ordinary text. Only guide pages use this.
   */
  directive?: Directive;
}

export const Markdown = memo(function Markdown({ source, className, headingLevel = 5, directive }: Props) {
  if (!source?.trim()) return null;
  return <div className={`md ${className ?? ''}`}>{blocks(source, headingLevel, directive)}</div>;
});
