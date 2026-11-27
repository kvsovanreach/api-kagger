import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApiModel } from '../lib/openapi';

interface Props {
  model: ApiModel;
  activeId: string | null;
  onNavigate: (sectionId: string) => void;
  showSchemas: boolean;
}

export function Sidebar({ model, activeId, onNavigate, showSchemas }: Props) {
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

  const schemas = useMemo(() => {
    if (!showSchemas) return [];
    const q = filter.trim().toLowerCase();
    return q ? model.schemas.filter((s) => s.name.toLowerCase().includes(q)) : model.schemas;
  }, [model, filter, showSchemas]);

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
    <nav className="sidebar" id="kagger-nav" ref={navRef} aria-label="API reference">
      <div className="sidebar-filter">
        <input
          type="search"
          placeholder="Filter"
          aria-label="Filter endpoints and schemas"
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

      {schemas.length > 0 && (
        <div className="nav-group">
          <a className="nav-group-title" {...link('schemas')}>
            Schemas
          </a>
          {schemas.map((entry) => {
            const id = `schema-${entry.slug}`;
            return (
              <a key={entry.slug} className={`nav-link nav-schema ${activeId === id ? 'is-active' : ''}`} {...link(id)}>
                <span className="nav-label">{entry.name}</span>
              </a>
            );
          })}
        </div>
      )}

      {!groups.length && !schemas.length && <p className="nav-empty">Nothing matches “{filter}”.</p>}
    </nav>
  );
}
