import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import { VERSION } from '../lib/version';
import type { ApiModel } from '../lib/openapi';
import type { GuidePage } from '../lib/search';

interface Props {
  model: ApiModel;
  activeId: string | null;
  /** Guide pages, listed above the endpoints. */
  pages: GuidePage[];
  onNavigate: (sectionId: string) => void;
  showSchemas: boolean;
  /** What an endpoint is called in the list: its summary, its path, or the summary with the path beneath. */
  labels: 'summary' | 'path' | 'both';
  /** Show which version of Kagger is running, at the foot of the list. */
  showVersion: boolean;
}

export function Sidebar({ model, pages, activeId, onNavigate, showSchemas, labels, showVersion }: Props) {
  const t = useT();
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

  const visiblePages = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? pages.filter((p) => p.title.toLowerCase().includes(q)) : pages;
  }, [pages, filter]);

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
          placeholder={t('Filter')}
          aria-label="Filter endpoints and schemas"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      <a className={`nav-link nav-intro ${activeId === 'intro' ? 'is-active' : ''}`} {...link('intro')}>
        {t('Introduction')}
      </a>

      {visiblePages.length > 0 && (
        <div className="nav-group">
          <span className="nav-group-title">{t('Guides')}</span>
          {visiblePages.map((page) => {
            const id = `page-${page.slug}`;
            return (
              <a key={page.slug} className={`nav-link ${activeId === id ? 'is-active' : ''}`} {...link(id)}>
                <span className="nav-label">{page.title}</span>
              </a>
            );
          })}
        </div>
      )}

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
                {labels === 'both' && op.summary ? (
                  <span className="nav-label nav-two">
                    <span className="nav-label">{op.summary}</span>
                    <code className="nav-path">{op.path}</code>
                  </span>
                ) : (
                  <span className={`nav-label ${labels === 'path' || !op.summary ? 'nav-label-path' : ''}`}>{labels === 'path' ? op.path : op.summary || op.path}</span>
                )}
                <span className={`method m-${op.method}`}>{op.verb ?? (op.method === 'delete' ? 'del' : op.method)}</span>
              </a>
            );
          })}
        </div>
      ))}

      {schemas.length > 0 && (
        <div className="nav-group">
          <a className="nav-group-title" {...link('schemas')}>
            {t('Schemas')}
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

      {!groups.length && !schemas.length && !visiblePages.length && <p className="nav-empty">{t('Nothing matches “{q}”.', { q: filter })}</p>}

      {showVersion && (
        <p className="nav-version" data-testid="kagger-version">
          Kagger <span>{VERSION}</span>
        </p>
      )}
    </nav>
  );
}
