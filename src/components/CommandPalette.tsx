import { useEffect, useMemo, useRef, useState } from 'react';
import type { Operation } from '../lib/openapi';
import { SearchIcon } from './Icons';
import { PathText } from './OperationView';

interface Props {
  operations: Operation[];
  onSelect: (sectionId: string) => void;
  onClose: () => void;
}

/** Ranks by where the words hit: summary first, then path, then description. */
function search(operations: Operation[], query: string): Operation[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return operations.slice(0, 50);
  const scored: { op: Operation; score: number }[] = [];
  for (const op of operations) {
    const summary = (op.summary ?? '').toLowerCase();
    const path = `${op.method} ${op.path} ${op.operationId ?? ''}`.toLowerCase();
    const rest = `${op.tags.join(' ')} ${op.description ?? ''}`.toLowerCase();
    let score = 0;
    let matchedAll = true;
    for (const w of words) {
      if (summary.includes(w)) score += summary.startsWith(w) ? 4 : 3;
      else if (path.includes(w)) score += 2;
      else if (rest.includes(w)) score += 1;
      else {
        matchedAll = false;
        break;
      }
    }
    if (matchedAll) scored.push({ op, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 50)
    .map((s) => s.op);
}

export function CommandPalette({ operations, onSelect, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const results = useMemo(() => search(operations, query), [operations, query]);

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    listRef.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && results[index]) {
      e.preventDefault();
      onSelect(`op-${results[index].id}`);
    }
  };

  return (
    <div className="overlay overlay-top" onMouseDown={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Search endpoints"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="palette-input">
          <SearchIcon />
          <input
            autoFocus
            type="text"
            placeholder="Search endpoints by name, path or method"
            aria-label="Search endpoints"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {results.map((op, i) => (
            <button
              key={op.id}
              type="button"
              role="option"
              aria-selected={i === index}
              className={`palette-item ${i === index ? 'is-active' : ''}`}
              onMouseMove={() => setIndex(i)}
              onClick={() => onSelect(`op-${op.id}`)}
            >
              <span className={`method m-${op.method}`}>{op.method}</span>
              <span className="palette-main">
                <span className="palette-title">{op.summary || op.operationId || op.path}</span>
                <code className="palette-path">
                  <PathText path={op.path} />
                </code>
              </span>
              <span className="palette-tag">{op.tags[0]}</span>
            </button>
          ))}
          {!results.length && <p className="palette-empty">No endpoints match “{query}”.</p>}
        </div>
      </div>
    </div>
  );
}
