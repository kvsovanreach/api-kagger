import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useModalFocus } from '../lib/a11y';
import { useT } from '../lib/i18n';
import { searchIndex, type SearchItem } from '../lib/search';
import { SearchIcon } from './Icons';
import { PathText } from './OperationView';

interface Props {
  index: SearchItem[];
  /** Called with the chosen section and the words that found it. */
  onSelect: (sectionId: string, query: string) => void;
  onClose: () => void;
}

/** Wraps each occurrence of the query words in <mark>. */
function highlight(text: string, words: string[]): ReactNode {
  if (!words.length) return text;
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(pattern).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

export function CommandPalette({ index, onSelect, onClose }: Props) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef);
  const results = useMemo(() => searchIndex(index, query), [index, query]);
  const words = useMemo(() => query.toLowerCase().split(/\s+/).filter(Boolean), [query]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && results[active]) {
      e.preventDefault();
      onSelect(results[active].item.sectionId, query);
    }
  };

  return (
    <div className="overlay overlay-top" onMouseDown={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Search the reference"
        tabIndex={-1}
        ref={dialogRef}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="palette-input">
          <SearchIcon />
          <input
            autoFocus
            type="text"
            placeholder={t('Search endpoints, parameters, fields and schemas')}
            aria-label="Search the reference"
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls="kagger-search-results"
            aria-autocomplete="list"
            aria-activedescendant={results[active] ? `kagger-search-${active}` : undefined}
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="palette-close" onClick={onClose}>
            <kbd>Esc</kbd>
            <span>{t('Cancel')}</span>
          </button>
        </div>
        <div className="palette-list" id="kagger-search-results" ref={listRef} role="listbox" aria-label="Results">
          {results.map(({ item, context }, i) => (
            <button
              key={item.sectionId}
              type="button"
              role="option"
              id={`kagger-search-${i}`}
              // Focus stays in the input; the arrow keys move the highlight.
              tabIndex={-1}
              aria-selected={i === active}
              className={`palette-item ${i === active ? 'is-active' : ''}`}
              onMouseMove={() => setActive(i)}
              onClick={() => onSelect(item.sectionId, query)}
            >
              {item.kind === 'operation' ? (
                <span className={`method m-${item.method}`}>{item.verb ?? item.method}</span>
              ) : (
                <span className="method palette-kind">{item.kind === 'page' ? '¶' : '{ }'}</span>
              )}
              <span className="palette-main">
                <span className="palette-title">{highlight(item.title, words)}</span>
                {context ? (
                  <span className="palette-context">
                    <span className="palette-context-label">{context.label}</span>
                    {highlight(context.excerpt, words)}
                  </span>
                ) : (
                  <code className="palette-path">
                    {item.kind === 'operation' ? <PathText path={item.subtitle} /> : item.subtitle}
                  </code>
                )}
              </span>
              <span className="palette-tag">{item.group}</span>
            </button>
          ))}
        </div>
        {!results.length && (
          <p className="palette-empty" role="status">
            {t('Nothing matches “{q}”.', { q: query })}
          </p>
        )}
      </div>
    </div>
  );
}
