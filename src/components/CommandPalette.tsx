import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { searchIndex, type SearchItem } from '../lib/search';
import { SearchIcon } from './Icons';
import { PathText } from './OperationView';

interface Props {
  index: SearchItem[];
  onSelect: (sectionId: string) => void;
  onClose: () => void;
}

/** Wraps each occurrence of the query words in <mark>. */
function highlight(text: string, words: string[]): ReactNode {
  if (!words.length) return text;
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(pattern).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

export function CommandPalette({ index, onSelect, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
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
      onSelect(results[active].item.sectionId);
    }
  };

  return (
    <div className="overlay overlay-top" onMouseDown={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Search the reference"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="palette-input">
          <SearchIcon />
          <input
            autoFocus
            type="text"
            placeholder="Search endpoints, parameters, fields and schemas"
            aria-label="Search the reference"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {results.map(({ item, context }, i) => (
            <button
              key={item.sectionId}
              type="button"
              role="option"
              aria-selected={i === active}
              className={`palette-item ${i === active ? 'is-active' : ''}`}
              onMouseMove={() => setActive(i)}
              onClick={() => onSelect(item.sectionId)}
            >
              {item.kind === 'operation' ? (
                <span className={`method m-${item.method}`}>{item.method}</span>
              ) : (
                <span className="method palette-kind">{'{ }'}</span>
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
          {!results.length && <p className="palette-empty">Nothing matches “{query}”.</p>}
        </div>
      </div>
    </div>
  );
}
