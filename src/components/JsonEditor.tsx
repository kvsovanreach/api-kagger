import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { caretContext, describeParseError, presentKeys, suggest, type Suggestion } from '../lib/jsonAssist';
import { translate } from '../lib/i18n';
import type { Schema } from '../lib/openapi';
import { validateSchema } from '../lib/validate';
import { highlightJson } from './CodeBlock';

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The (dereferenced) schema the body should fit, when the spec gives one. */
  schema?: Schema;
}

interface Popup {
  items: Suggestion[];
  active: number;
  /** Text offsets the chosen suggestion replaces. */
  from: number;
  to: number;
  top: number;
  left: number;
}

const INDENT = '  ';
const LINE_HEIGHT = 20;

/**
 * A JSON editor for request bodies: a plain textarea (so typing, selection,
 * undo and assistive tech all behave natively) drawn over a syntax-highlighted
 * copy of its text. It checks the body against the schema as you type and
 * suggests property names where one is expected.
 */
export function JsonEditor({ id, value, onChange, schema }: Props) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const backdrop = useRef<HTMLPreElement>(null);
  const [popup, setPopup] = useState<Popup | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const listId = useId();
  const statusId = useId();

  // Restore the caret after an edit made in code (indenting, completing a name).
  useLayoutEffect(() => {
    if (pendingCaret.current === null || !textarea.current) return;
    textarea.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  });

  const report = useMemo(() => {
    if (!value.trim()) return { state: 'empty' as const, lines: [] as string[] };
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      return { state: 'invalid' as const, lines: [describeParseError(value)] };
    }
    if (!schema) return { state: 'ok' as const, lines: [] };
    const { issues, total } = validateSchema(parsed, schema, 'request');
    if (!total) return { state: 'ok' as const, lines: [] };
    const lines = issues.slice(0, 6).map((i) => `${i.path || 'body'} ${i.message}`);
    if (total > lines.length) lines.push(`…and ${total - lines.length} more`);
    return { state: 'mismatch' as const, lines };
  }, [value, schema]);

  const edit = (next: string, caret: number) => {
    pendingCaret.current = caret;
    onChange(next);
  };

  /** Where the caret is on screen, relative to the editor box, from its line and column. */
  const caretPosition = (el: HTMLTextAreaElement, offset: number) => {
    const before = el.value.slice(0, offset);
    const line = before.split('\n').length - 1;
    const column = before.length - before.lastIndexOf('\n') - 1;
    const probe = document.createElement('span');
    probe.textContent = '0'.repeat(10);
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:inherit';
    el.parentElement!.append(probe);
    const charWidth = probe.getBoundingClientRect().width / 10;
    probe.remove();
    const style = getComputedStyle(el);
    return {
      top: parseFloat(style.paddingTop) + (line + 1) * LINE_HEIGHT - el.scrollTop + 2,
      left: Math.max(0, Math.min(parseFloat(style.paddingLeft) + column * charWidth - el.scrollLeft, el.clientWidth - 220)),
    };
  };

  const refreshSuggestions = (text: string, caret: number, force = false) => {
    const el = textarea.current;
    if (!el || !schema) return setPopup(null);
    const context = caretContext(text, caret);
    // Offer names when asked (Ctrl+Space), or once a name is being typed.
    if (!context.inKey || (!force && context.start === caret)) return setPopup(null);
    const items = suggest(schema, context, presentKeys(text, context.path)).slice(0, 8);
    if (!items.length) return setPopup(null);
    // Swallow a closing quote the user already has after the caret.
    const to = text[caret] === '"' && text[context.start] === '"' ? caret + 1 : caret;
    setPopup({ items, active: 0, from: context.start, to, ...caretPosition(el, context.start) });
  };

  const accept = (item: Suggestion) => {
    if (!popup) return;
    const after = value.slice(popup.to);
    // Do not add a second colon when completing the name of an existing property.
    const insert = /^\s*:/.test(after) ? JSON.stringify(item.name) : item.insert;
    const back = insert === item.insert ? item.caretBack : 0;
    setPopup(null);
    edit(value.slice(0, popup.from) + insert + after, popup.from + insert.length - back);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    if (popup) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        return setPopup({ ...popup, active: (popup.active + step + popup.items.length) % popup.items.length });
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        return accept(popup.items[popup.active]);
      }
      if (e.key === 'Escape') {
        // Close only the suggestions, not the console or a dialog around it.
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        return setPopup(null);
      }
    }
    if (e.key === ' ' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      return refreshSuggestions(el.value, el.selectionStart, true);
    }
    const { selectionStart: start, selectionEnd: end } = el;
    if (e.key === 'Tab' && !e.shiftKey && start === end && /\S/.test(value.slice(value.lastIndexOf('\n', start - 1) + 1, start)) === false) {
      // Tab indents only at the start of a line; elsewhere it moves focus as usual.
      e.preventDefault();
      edit(value.slice(0, start) + INDENT + value.slice(end), start + INDENT.length);
    } else if (e.key === 'Enter' && start === end) {
      // Keep the current indentation, one level deeper after an opening bracket.
      e.preventDefault();
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const indent = /^[ \t]*/.exec(value.slice(lineStart, start))![0];
      const opens = /[{[]\s*$/.test(value.slice(lineStart, start));
      const closes = opens && /^\s*[}\]]/.test(value.slice(start));
      const inner = `\n${indent}${opens ? INDENT : ''}`;
      edit(value.slice(0, start) + inner + (closes ? `\n${indent}` : '') + value.slice(end), start + inner.length);
    }
  };

  const format = () => {
    try {
      onChange(JSON.stringify(JSON.parse(value), null, 2));
    } catch {
      /* the status line already says what is wrong */
    }
  };

  // The highlighted copy scrolls with the textarea.
  const syncScroll = () => {
    if (backdrop.current && textarea.current) {
      backdrop.current.scrollTop = textarea.current.scrollTop;
      backdrop.current.scrollLeft = textarea.current.scrollLeft;
    }
  };
  useEffect(syncScroll, [value]);
  // Suggestions are placed for one scroll position; a real scroll puts them out of place.
  const lastScroll = useRef({ top: 0, left: 0 });
  const onScroll = () => {
    syncScroll();
    const el = textarea.current;
    if (!el) return;
    if (el.scrollTop !== lastScroll.current.top || el.scrollLeft !== lastScroll.current.left) setPopup(null);
    lastScroll.current = { top: el.scrollTop, left: el.scrollLeft };
  };

  const rows = Math.min(16, Math.max(5, value.split('\n').length + 1));
  return (
    <div className={`json-editor is-${report.state}`}>
      <div className="json-editor-box" style={{ height: rows * LINE_HEIGHT + 18 }}>
        <pre className="json-editor-highlight" ref={backdrop} aria-hidden="true">
          {highlightJson(value)}
          {'\n'}
        </pre>
        <textarea
          id={id}
          ref={textarea}
          className="json-editor-input"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          wrap="off"
          value={value}
          aria-describedby={statusId}
          aria-invalid={report.state === 'invalid'}
          role={popup ? 'combobox' : undefined}
          aria-autocomplete={schema ? 'list' : undefined}
          aria-expanded={popup ? true : undefined}
          aria-controls={popup ? listId : undefined}
          aria-activedescendant={popup ? `${listId}-${popup.active}` : undefined}
          onChange={(e) => {
            onChange(e.target.value);
            refreshSuggestions(e.target.value, e.target.selectionStart);
          }}
          onKeyDown={onKeyDown}
          onScroll={onScroll}
          onBlur={() => setPopup(null)}
        />
        {popup && (
          <ul className="json-suggest" id={listId} role="listbox" aria-label="Property names" style={{ top: popup.top, left: popup.left }}>
            {popup.items.map((item, i) => (
              <li
                key={item.name}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === popup.active}
                className={i === popup.active ? 'is-active' : ''}
                // mousedown, not click: the textarea must not lose focus first.
                onMouseDown={(e) => {
                  e.preventDefault();
                  accept(item);
                }}
              >
                <code>{item.name}</code>
                <span>
                  {item.type}
                  {item.required ? ' · required' : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="json-editor-foot">
        <div className="json-editor-status" id={statusId} role="status">
          {report.state === 'ok' && <span className="json-ok">{schema ? translate('Valid JSON, and it fits the documented schema.') : translate('Valid JSON.')}</span>}
          {report.state === 'empty' && <span>{translate('No body will be sent.')}</span>}
          {report.state === 'invalid' && <span className="json-bad">{translate('Not valid JSON:')} {report.lines[0]}</span>}
          {report.state === 'mismatch' && (
            <>
              <span className="json-warn">{translate('Does not fit the documented schema:')}</span>
              <ul>
                {report.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          )}
        </div>
        <button type="button" className="link json-format" onClick={format} disabled={report.state === 'invalid' || report.state === 'empty'}>
          {translate('Format')}
        </button>
      </div>
    </div>
  );
}
