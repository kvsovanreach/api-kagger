import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { AuthDialog, HistoryDialog, OpenSpecDialog, type SpecSource } from './components/Dialogs';
import { ClockIcon, FileIcon, LockIcon, Logo, MenuIcon, MoonIcon, SearchIcon, SunIcon } from './components/Icons';
import { Markdown } from './components/Markdown';
import { LazyOperation } from './components/LazyOperation';
import { Sidebar } from './components/Sidebar';
import { fetchSpec, loadModel, type ApiModel } from './lib/openapi';
import type { KaggerOptions } from './lib/options';
import type { AuthValues } from './lib/request';
import { addToHistory, loadHistory, saveHistory, specStorageKey, type HistoryEntry } from './lib/storage';

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; model: ApiModel };

type Theme = 'light' | 'dark';

function sourceFrom(options: KaggerOptions): SpecSource {
  if (options.spec !== undefined) {
    const text = typeof options.spec === 'string' ? options.spec : JSON.stringify(options.spec);
    return { kind: 'text', text, name: 'Embedded spec' };
  }
  return { kind: 'url', url: options.url ?? '' };
}

function initialTheme(options: KaggerOptions): Theme {
  if (options.theme === 'light' || options.theme === 'dark') return options.theme;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('kagger.theme');
  } catch {
    /* storage unavailable */
  }
  if (saved === 'light' || saved === 'dark') return saved;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Specs with more endpoints than this render sections as they are scrolled near. */
const LAZY_THRESHOLD = 40;
/** Sections rendered straight away in lazy mode, so the first screen is never a placeholder. */
const EAGER_SECTIONS = 4;

/**
 * Scrolls to a section and keeps it pinned there for a moment: sections
 * around it may still be rendering and changing height. Any user input
 * releases the pin.
 */
function scrollToSection(id: string) {
  const target = () => document.getElementById(id);
  target()?.scrollIntoView();
  const offset = target()?.getBoundingClientRect().top;
  if (offset === undefined) return;

  const deadline = performance.now() + 700;
  let cancelled = false;
  const cancel = () => (cancelled = true);
  const inputs = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
  inputs.forEach((type) => window.addEventListener(type, cancel, { once: true, passive: true }));
  const pin = () => {
    const el = target();
    if (cancelled || !el || performance.now() > deadline) {
      inputs.forEach((type) => window.removeEventListener(type, cancel));
      return;
    }
    if (Math.abs(el.getBoundingClientRect().top - offset) > 1) el.scrollIntoView();
    requestAnimationFrame(pin);
  };
  requestAnimationFrame(pin);
}

function loadAuth(): AuthValues {
  try {
    return JSON.parse(sessionStorage.getItem('kagger.auth') ?? '{}');
  } catch {
    return {};
  }
}

export default function App({ options }: { options: KaggerOptions }) {
  const [theme, setTheme] = useState<Theme>(() => initialTheme(options));
  const [source, setSource] = useState<SpecSource>(() => sourceFrom(options));
  const sampleUrl = options.sampleUrl;
  const tryIt = options.tryIt !== false;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const accent =
    typeof options.accentColor === 'string' ? options.accentColor : options.accentColor?.[theme];
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [serverIndex, setServerIndex] = useState(0);
  const [auth, setAuth] = useState<AuthValues>(loadAuth);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'auth' | 'open' | 'search' | 'history' | null>(null);
  const [navOpen, setNavOpen] = useState(false);

  // Follow option changes made through `instance.update()`.
  const specKey = typeof options.spec === 'string' ? options.spec : options.spec ? JSON.stringify(options.spec) : options.url;
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSource(sourceFrom(options));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specKey]);
  useEffect(() => {
    if (options.theme === 'light' || options.theme === 'dark') setTheme(options.theme);
  }, [options.theme]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem('kagger.theme', next);
    } catch {
      /* storage unavailable */
    }
  };

  // Load and parse the spec whenever the source changes.
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    (async () => {
      try {
        if (source.kind === 'url' && !source.url) {
          throw new Error('No spec was provided. Pass a `url` or a `spec` to Kagger.mount().');
        }
        const text = source.kind === 'url' ? await fetchSpec(source.url) : source.text;
        const base = source.kind === 'url' ? new URL(source.url, location.href).href : location.href;
        const model = await loadModel(text, base);
        if (cancelled) return;
        const preferred = optionsRef.current.defaultServer;
        let index = 0;
        if (typeof preferred === 'number') {
          index = Math.min(Math.max(0, Math.trunc(preferred)), model.servers.length - 1);
        } else if (typeof preferred === 'string' && preferred) {
          const url = new URL(preferred, base).toString().replace(/\/+$/, '');
          index = model.servers.findIndex((s) => s.url === url);
          if (index < 0) {
            model.servers.unshift({ url, description: 'Default' });
            index = 0;
          }
        }
        setServerIndex(index);
        setState({ status: 'ready', model });
        document.title = `${model.title} · Kagger`;
      } catch (err) {
        if (!cancelled) setState({ status: 'error', message: (err as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source]);

  const model = state.status === 'ready' ? state.model : null;

  const navigate = useCallback((id: string) => {
    scrollToSection(id);
    history.replaceState(null, '', `#${id}`);
    setActiveId(id);
    setNavOpen(false);
    setDialog(null);
  }, []);

  // Jump to the section named in the URL once the spec is on screen.
  useEffect(() => {
    if (!model) return;
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) requestAnimationFrame(() => scrollToSection(id));
    else window.scrollTo(0, 0);

    // Also follow hash changes made outside the app (a pasted link, an in-page anchor).
    const onHashChange = () => {
      const next = decodeURIComponent(location.hash.slice(1));
      if (next) scrollToSection(next);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [model]);

  // Scroll spy: the active section is the last one whose top has passed the header.
  useEffect(() => {
    if (!model) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      let current: string | null = null;
      for (const el of document.querySelectorAll<HTMLElement>('[data-section]')) {
        if (el.getBoundingClientRect().top > 140) break;
        current = el.dataset.section ?? null;
      }
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) {
        const all = document.querySelectorAll<HTMLElement>('[data-section]');
        current = all[all.length - 1]?.dataset.section ?? current;
      }
      setActiveId((prev) => {
        const next = current ?? 'intro';
        if (prev !== next) history.replaceState(null, '', `#${next}`);
        return next;
      });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [model]);

  // Global shortcuts: Cmd/Ctrl+K or "/" opens search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '');
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        setDialog((d) => (d === 'search' ? null : 'search'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openSpec = (next: SpecSource) => {
    const params = new URLSearchParams(location.search);
    params.delete('url');
    if (next.kind === 'url' && next.url !== sampleUrl) params.set('spec', next.url);
    else params.delete('spec');
    const query = params.toString();
    history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}`);
    setSource(next);
    setDialog(null);
  };

  const saveAuth = (next: AuthValues) => {
    setAuth(next);
    sessionStorage.setItem('kagger.auth', JSON.stringify(next));
    setDialog(null);
  };

  // Remembered inputs and history are kept per spec.
  const storageKey = useMemo(() => {
    if (options.persist === false || !model) return null;
    return specStorageKey(source.kind === 'url' ? new URL(source.url, location.href).href : `inline:${model.title}`);
  }, [options.persist, model, source]);
  const [sent, setSent] = useState<HistoryEntry[]>([]);
  const [restore, setRestore] = useState<HistoryEntry | null>(null);
  useEffect(() => {
    setSent(storageKey ? loadHistory(storageKey) : []);
    setRestore(null);
  }, [storageKey]);
  const recordSent = useCallback(
    (entry: HistoryEntry) => {
      if (!storageKey) return;
      setSent((prev) => {
        const next = addToHistory(prev, entry);
        saveHistory(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );
  const pickHistory = (entry: HistoryEntry) => {
    // A copy, so picking the same entry twice still counts as a new request to restore.
    setRestore({ ...entry });
    navigate(`op-${entry.opId}`);
  };
  const clearHistory = () => {
    setSent([]);
    if (storageKey) saveHistory(storageKey, []);
    setDialog(null);
  };

  const openAuth = useCallback(() => setDialog('auth'), []);
  const closeDialog = useCallback(() => setDialog(null), []);

  const lazy = (model?.operations.length ?? 0) > LAZY_THRESHOLD;
  const eagerIds = useMemo(
    () => new Set(model?.groups.flatMap((g) => g.operations).slice(0, EAGER_SECTIONS).map((op) => op.id)),
    [model],
  );
  const server = model?.servers[Math.min(serverIndex, model.servers.length - 1)];
  const authCount = model ? model.securitySchemes.filter((s) => auth[s.key]?.trim()).length : 0;

  return (
    <div
      className={`kagger app ${navOpen ? 'nav-open' : ''} ${accent ? 'custom-accent' : ''}`}
      data-theme={theme}
      style={accent ? ({ '--accent': accent } as React.CSSProperties) : undefined}
    >
      <header className="topbar">
        <button type="button" className="icon-btn nav-toggle" onClick={() => setNavOpen((v) => !v)} aria-label="Toggle navigation">
          <MenuIcon />
        </button>
        <a className="brand" href="#intro" onClick={(e) => (e.preventDefault(), navigate('intro'))}>
          {options.logo ? <img className="brand-logo" src={options.logo} alt="" /> : <Logo />}
          <span>{options.title ?? 'Kagger'}</span>
        </a>

        <button type="button" className="search-trigger" onClick={() => setDialog('search')} disabled={!model}>
          <SearchIcon />
          <span>Search endpoints</span>
          <kbd>{IS_MAC ? '⌘K' : 'Ctrl K'}</kbd>
        </button>

        <div className="topbar-actions">
          {model && server && (
            <label className="server-picker" title="Base URL for requests and code samples">
              <span>Server</span>
              {model.servers.length > 1 ? (
                <select value={serverIndex} onChange={(e) => setServerIndex(Number(e.target.value))} aria-label="Server">
                  {model.servers.map((s, i) => (
                    <option key={s.url} value={i}>
                      {s.description ? `${s.description} — ${s.url}` : s.url}
                    </option>
                  ))}
                </select>
              ) : (
                <code>{server.url}</code>
              )}
            </label>
          )}
          {tryIt && model && model.securitySchemes.length > 0 && (
            <button type="button" className={`btn ${authCount ? 'btn-soft' : 'btn-outline'}`} onClick={openAuth} data-testid="authorize">
              <LockIcon />
              <span className="btn-label">{authCount ? 'Authorized' : 'Authorize'}</span>
            </button>
          )}
          {tryIt && storageKey && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setDialog('history')}
              aria-label={`Request history (${sent.length})`}
              title="Request history"
              data-testid="history"
            >
              <ClockIcon />
            </button>
          )}
          {options.allowOpenSpec && (
            <button type="button" className="btn btn-outline" onClick={() => setDialog('open')}>
              <FileIcon />
              <span className="btn-label">Open spec</span>
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
      </header>

      {model && <Sidebar model={model} activeId={activeId} onNavigate={navigate} />}
      {navOpen && <div className="nav-scrim" onClick={() => setNavOpen(false)} />}

      <main className={`main ${model ? '' : 'main-center'}`}>
        {state.status === 'loading' && <p className="state">Loading spec…</p>}

        {state.status === 'error' && (
          <div className="state state-error" role="alert">
            <h1>That spec could not be opened</h1>
            <p>{state.message}</p>
            {options.allowOpenSpec && (
              <div className="state-actions">
                <button type="button" className="btn btn-primary" onClick={() => setDialog('open')}>
                  Open another spec
                </button>
                {sampleUrl && (
                  <button type="button" className="btn btn-outline" onClick={() => openSpec({ kind: 'url', url: sampleUrl })}>
                    Load the sample
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {model && server && (
          <>
            <section className="intro" id="intro" data-section="intro">
              <div className="intro-eyebrow">
                {model.version && <span className="badge badge-accent">v{model.version.replace(/^v/i, '')}</span>}
                <span className="badge">{model.specVersion}</span>
                <span className="badge">
                  {model.operations.length} {model.operations.length === 1 ? 'endpoint' : 'endpoints'}
                </span>
              </div>
              <h1>{model.title}</h1>
              <Markdown source={model.description} className="intro-desc" />
            </section>

            {model.groups.map((group) => (
              <div className="group" key={group.slug}>
                <header className="group-head" id={`tag-${group.slug}`} data-section={`tag-${group.slug}`}>
                  <h2>{group.name}</h2>
                  <Markdown source={group.description} className="group-desc" />
                </header>
                {group.operations.map((op) => (
                  <LazyOperation
                    key={op.id}
                    eager={!lazy || eagerIds.has(op.id)}
                    op={op}
                    serverUrl={server.url}
                    schemes={model.securitySchemes}
                    auth={auth}
                    onAuthorize={openAuth}
                    tryIt={tryIt}
                    storageKey={storageKey}
                    onSent={recordSent}
                    restore={restore?.opId === op.id ? restore : null}
                  />
                ))}
              </div>
            ))}

            {!model.operations.length && <p className="state">This spec does not define any endpoints.</p>}
          </>
        )}
      </main>

      {dialog === 'search' && model && (
        <CommandPalette operations={model.operations} onSelect={navigate} onClose={closeDialog} />
      )}
      {dialog === 'auth' && model && (
        <AuthDialog
          schemes={model.securitySchemes}
          auth={auth}
          oauthDefaults={options.oauth}
          onSave={saveAuth}
          onClose={closeDialog}
        />
      )}
      {dialog === 'history' && (
        <HistoryDialog
          entries={sent.filter((e) => model?.operations.some((op) => op.id === e.opId))}
          onPick={pickHistory}
          onClear={clearHistory}
          onClose={closeDialog}
        />
      )}
      {dialog === 'open' && (
        <OpenSpecDialog current={source} sampleUrl={sampleUrl} onOpen={openSpec} onClose={closeDialog} />
      )}
    </div>
  );
}
