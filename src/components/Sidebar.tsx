import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApiModel } from '../lib/openapi';

interface Props {
  model: ApiModel;
  activeId: string | null;
  onNavigate: (sectionId: string) => void;
}

export function Sidebar({ model, activeId, onNavigate }: Props) {
  const [filter, setFilter] = useState('');
  const navRef = useRef<HTMLElement>(null);

  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return model.groups;
    return model.groups
      .map((g) => ({
        ...g,
        operations: g.operations.filter((op) =>
          `${op.method} ${op.path} ${op.summary ?? ''} ${op.operationId ?? ''}`.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.operations.length);
  }, [model, filter]);

  // Keep the highlighted entry in view as the page scrolls.
  useEffect(() => {
    if (!activeId) return;
    navRef.current?.querySelector(`[data-nav="${CSS.escape(activeId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const link = (id: string) => ({
    href: `#${id}`,
    'data-nav': id,
    'aria-current': activeId === id ? ('true' as const) : undefined,
    onClick: (e: React.MouseEvent) => {
      e.preventDefault();
      onNavigate(id);
    },
  });

  return (
    <nav className="sidebar" ref={navRef} aria-label="API reference">
      <div className="sidebar-filter">
        <input
          type="search"
          placeholder="Filter endpoints"
          aria-label="Filter endpoints"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      <a className={`nav-link nav-intro ${activeId === 'intro' ? 'is-active' : ''}`} {...link('intro')}>
        Introduction
      </a>

      {groups.map((group) => (
        <div className="nav-group" key={group.slug}>
          <a className="nav-group-title" {...link(`tag-${group.slug}`)}>
            {group.name}
          </a>
          {group.operations.map((op) => {
            const id = `op-${op.id}`;
            return (
              <a
                key={op.id}
                className={`nav-link ${activeId === id ? 'is-active' : ''} ${op.deprecated ? 'is-deprecated' : ''}`}
                {...link(id)}
              >
                <span className="nav-label">{op.summary || op.path}</span>
                <span className={`method m-${op.method}`}>{op.method === 'delete' ? 'del' : op.method}</span>
              </a>
            );
          })}
        </div>
      ))}

      {!groups.length && <p className="nav-empty">No endpoints match “{filter}”.</p>}
    </nav>
  );
}
