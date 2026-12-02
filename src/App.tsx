import { scrollerOf } from './lib/scroll';
import { freshSession, loadSession, maySendTokenTo, saveSession, signIn, type Session } from './lib/login';
import { ensureKhmerFont, hasKhmer } from './lib/khmerFont';
import { safeImage, safeLink } from './lib/url';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CopyLinkButton } from './components/CodeBlock';
import { ConfirmHost, confirmAction } from './components/Confirm';
import { Select } from './components/Controls';
import { CommandPalette } from './components/CommandPalette';
import { AuthDialog, EnvironmentsDialog, LintDialog, OpenSpecDialog, RequestsDialog, VariablesDialog, type SpecSource } from './components/Dialogs';
import { asRestore, exportCollection, importFromText, loadCollection, newRequest, saveCollection, type SavedRequest } from './lib/collection';
import { ClockIcon, FileIcon, LockIcon, Logo, MenuIcon, MoonIcon, SearchIcon, SunIcon } from './components/Icons';
import { Markdown } from './components/Markdown';
import { LazyOperation } from './components/LazyOperation';
import { SchemaSection } from './components/SchemaSection';
import { SchemaLinks } from './components/SchemaView';
import { Sidebar } from './components/Sidebar';
import { CHANGE_HEADINGS, diffModels, summarizeDiff, type DiffReport } from './lib/diff';
import { INTROSPECTION_QUERY } from './lib/formats';
import { lintSpec, summarize, type LintReport } from './lib/lint';
import { HostContext, type Host } from './lib/host';
import { fetchSpec, loadDocument, plainServer, restrictModel, serverUrl, type ApiModel } from './lib/openapi';
import { LOCALES, saveLocale, savedLocale, setLocale, translate, useT } from './lib/i18n';
import type { KaggerOptions } from './lib/options';
import { mockResponse } from './lib/mock';
import { refreshOAuthToken, type OAuthGrant } from './lib/oauth';
import type { Operation } from './lib/openapi';
import { sendRequest } from './lib/request';
import { awsScope, parseAwsCredentials, signAwsV4 } from './lib/sigv4';
import { runCollection, type RunReport, type StepResult } from './lib/runner';
import { readVariables } from './lib/variables';
import type { AuthValues, BuiltRequest, LiveResponse } from './lib/request';
import { buildSearchIndex, type GuidePage } from './lib/search';
import {
  addToHistory,
  loadEnvironments,
  loadHistory,
  saveEnvironments,
  saveHistory,
  specStorageKey,
  type CustomEnvironment,
  type HistoryEntry,
} from './lib/storage';

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

type LoadState =
  | { status: 'loading' }
  /** The docs ask for a sign-in before anything is loaded. */
  | { status: 'signin' }
  | { status: 'error'; message: string }
  | { status: 'ready'; model: ApiModel; report: LintReport | null };

type Theme = 'light' | 'dark';

/** Asks a GraphQL endpoint for its schema, and notes the endpoint so requests go back to it. */
async function introspect(endpoint: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query: INTROSPECTION_QUERY }) });
  } catch {
    throw new Error(`Could not reach the GraphQL endpoint ${endpoint}. It may be down, or it may not allow cross-origin requests from this page.`);
  }
  const result = await res.json().catch(() => null);
  if (!res.ok || !result?.data?.__schema) {
    throw new Error(`${endpoint} did not answer the introspection query${result?.errors?.[0]?.message ? `: ${result.errors[0].message}` : ' (introspection may be switched off)'}.`);
  }
  return JSON.stringify({ ...result, endpoint: new URL(endpoint, location.href).href });
}

/** Index of the API named in `?api=`, or the first one. */
function initialApi(options: KaggerOptions): number {
  const wanted = new URLSearchParams(location.search).get('api');
  return Math.max(0, (options.specs ?? []).findIndex((s) => s.name === wanted));
}

/** What a `loadSpec` callback returned, as text to parse. */
const asText = (loaded: string | object) => (typeof loaded === 'string' ? loaded : JSON.stringify(loaded));

function sourceFrom(options: KaggerOptions, api = 0): SpecSource {
  const chosen = options.specs?.[api];
  if (chosen) {
    if (chosen.spec !== undefined) return { kind: 'text', text: typeof chosen.spec === 'string' ? chosen.spec : JSON.stringify(chosen.spec), name: chosen.name };
    return { kind: 'url', url: chosen.url ?? '' };
  }
  if (options.graphql) return { kind: 'graphql', url: options.graphql };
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

/** With more named schemas than this, the Schemas section starts collapsed. */
const OPEN_SCHEMAS_LIMIT = 30;

/** Value of the picker entry that opens the environments dialog instead of selecting one. */
const MANAGE = '__manage';
/** The environment that answers from the spec inside the browser. Its URL only appears in code samples. */
const MOCK_ENV = 'mock';
const MOCK_URL = `${location.origin}/kagger-mock`;
const STATUS_TEXT: Record<number, string> = { 200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 409: 'Conflict', 422: 'Unprocessable Entity', 500: 'Internal Server Error' };
const VARIABLES = '__variables';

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
  // Embedded, only Kagger's own box moves; the page around it stays where it is.
  const scroller = scrollerOf(target());
  const top = (el: HTMLElement) => el.getBoundingClientRect().top - (scroller?.getBoundingClientRect().top ?? 0);
  const jump = (el: HTMLElement | null | undefined) => {
    if (!el) return;
    // 80px is the room the sticky top bar needs (see scroll-margin-top in the stylesheet).
    if (scroller) scroller.scrollTop += top(el) - (el.dataset.section === 'intro' ? 0 : 80);
    else el.scrollIntoView();
  };
  jump(target());
  const first = target();
  const offset = first ? top(first) : undefined;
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
    if (Math.abs(top(el) - offset) > 1) jump(el);
    requestAnimationFrame(pin);
  };
  requestAnimationFrame(pin);
}

/** Credentials live in sessionStorage (this tab only), one set per environment. */
type AuthByEnvironment = Record<string, AuthValues>;

function loadAuth(specKey: string): AuthByEnvironment {
  try {
    const saved = JSON.parse(sessionStorage.getItem(`kagger.auth.${specKey}`) ?? '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}

const NO_AUTH: AuthValues = {};

interface Environment {
  id: string;
  name: string;
  url: string;
  builtIn: boolean;
}

export default function App({ options }: { options: KaggerOptions }) {
  const [theme, setTheme] = useState<Theme>(() => initialTheme(options));
  const [api, setApi] = useState(() => initialApi(options));
  const [source, setSource] = useState<SpecSource>(() => sourceFrom(options, initialApi(options)));
  const sampleUrl = options.sampleUrl;
  // Interface language: the `locale` option, with `messages` to override or add strings.
  // Applied before the first render of the children, then again whenever the options change.
  const localeKey = `${options.locale ?? 'en'}|${JSON.stringify(options.messages ?? {})}`;
  // A visitor's own choice (from the switcher) wins over the configured language.
  const [chosenLocale, setChosenLocale] = useState(() => (options.languageSwitcher ? savedLocale() : null));
  const activeLocale = chosenLocale ?? options.locale ?? 'en';
  useState(() => setLocale(activeLocale, options.messages));
  // The Khmer glyphs are a separate stylesheet, fetched only when Khmer text is on the page.
  const hostText = `${options.title ?? ''}${options.footer ?? ''}${(options.pages ?? []).map((p) => p.title + p.content).join('')}${(options.links ?? []).map((l) => l.label).join('')}${JSON.stringify(options.messages ?? '')}`;
  useEffect(() => {
    if (activeLocale === 'km' || hasKhmer(hostText)) ensureKhmerFont(options.khmerFontUrl);
  }, [activeLocale, hostText, options.khmerFontUrl]);
  useLayoutEffect(() => {
    setLocale(activeLocale, optionsRef.current.messages);
  }, [localeKey, activeLocale]);
  const t = useT();
  const tryIt = options.tryIt !== false;
  const customLogo = safeImage(typeof options.logo === 'string' ? options.logo : (options.logo?.[theme] ?? options.logo?.light ?? options.logo?.dark));
  const cobrand = options.logoLayout === 'cobrand';
  const optionsRef = useRef(options);
  optionsRef.current = options;
  // One colour is enough: on the dark theme it is lightened, so it still reads against a dark page.
  const accent =
    typeof options.accentColor === 'string'
      ? theme === 'dark'
        ? `color-mix(in oklab, ${options.accentColor} 45%, white)`
        : options.accentColor
      : (options.accentColor?.[theme] ?? (theme === 'dark' && options.accentColor?.light ? `color-mix(in oklab, ${options.accentColor.light} 45%, white)` : undefined));
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  // Embedded in another application: scroll inside our own box and leave the address alone.
  const embedded = Boolean(options.embedded);
  const embeddedRef = useRef(embedded);
  embeddedRef.current = embedded;
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollTop = () => (scrollerOf(rootRef.current) ?? window).scrollTo(0, 0);
  // The stylesheet sizes sticky panels from the height available, which embedded is the root's, not the window's.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!embedded || !root || typeof ResizeObserver === 'undefined') return;
    const measure = () => root.style.setProperty('--kagger-h', `${root.clientHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--kagger-h');
    };
  }, [embedded]);
  // Signing in to the docs themselves (the `login` option).
  const login = options.login;
  const [session, setSession] = useState<Session | null>(() => (login ? loadSession(login) : null));
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const [signInState, setSignInState] = useState<{ busy: boolean; error?: string }>({ busy: false });
  // Who is signed in, not which token they hold: a renewed token must not reload the page.
  const sessionKey = session ? `${session.name}|${session.roles.join(',')}` : '';
  const gated = Boolean(login?.required && !session);
  const [serverIndex, setServerIndex] = useState(0);
  const [authByEnv, setAuthByEnv] = useState<AuthByEnvironment>({});
  const [customEnvs, setCustomEnvs] = useState<CustomEnvironment[]>([]);
  const [envId, setEnvId] = useState<string | null>(null);
  const [serverVars, setServerVars] = useState<Record<string, Record<string, string>>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'auth' | 'open' | 'search' | 'history' | 'envs' | 'vars' | 'lint' | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  /** The section last navigated to; collapsed sections open when they are the target. */
  const [focusId, setFocusId] = useState<string | null>(null);

  // Follow option changes made through `instance.update()`.
  const specNames = (options.specs ?? []).map((s) => s.name).join('\n');
  const sourceKey = options.specs?.length
    ? `${specNames}\n${api}`
    : typeof options.spec === 'string' ? options.spec : options.spec ? JSON.stringify(options.spec) : options.url;
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSource(sourceFrom(options, api));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  const switchApi = (index: number) => {
    const params = new URLSearchParams(location.search);
    params.set('api', options.specs![index].name);
    // A different API has different sections, so the old hash no longer applies.
    if (!embeddedRef.current) history.replaceState(null, '', `${location.pathname}?${params}`);
    setApi(index);
    scrollTop();
  };

  // Guide pages: use the given text, or load it from a URL.
  const [pages, setPages] = useState<GuidePage[]>([]);
  const pagesKey = JSON.stringify(options.pages ?? []);
  useEffect(() => {
    let cancelled = false;
    const wanted = optionsRef.current.pages ?? [];
    const slugs = new Set<string>();
    const slugFor = (title: string) => {
      let slug = title.toLowerCase().replace(/[^a-z0-9\u1780-\u17ff]+/g, '-').replace(/^-|-$/g, '') || 'page';
      while (slugs.has(slug)) slug += '-2';
      slugs.add(slug);
      return slug;
    };
    Promise.all(
      wanted.map(async (page) => {
        const slug = slugFor(page.title);
        if (page.content !== undefined || !page.url) return { title: page.title, slug, markdown: page.content ?? '' };
        try {
          return { title: page.title, slug, markdown: await fetchSpec(page.url) };
        } catch (err) {
          return { title: page.title, slug, markdown: `This page could not be loaded: ${(err as Error).message}` };
        }
      }),
    ).then((loaded) => !cancelled && setPages(loaded));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagesKey]);
  useEffect(() => {
    if (options.theme === 'light' || options.theme === 'dark') setTheme(options.theme);
  }, [options.theme]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    hostRef.current?.emit('theme', { theme: next });
    try {
      localStorage.setItem('kagger.theme', next);
    } catch {
      /* storage unavailable */
    }
  };

  // Load and parse the spec whenever the source changes.
  useEffect(() => {
    let cancelled = false;
    if (gated) {
      setState({ status: 'signin' });
      return;
    }
    setState({ status: 'loading' });
    (async () => {
      try {
        // A signed-in visitor's token goes with the request, so the server can decide what to send back.
        let headers: Record<string, string> | undefined;
        const signedIn = sessionRef.current;
        if (login && signedIn && source.kind === 'url' && maySendTokenTo(source.url, login)) {
          const fresh = await freshSession(login, signedIn);
          if (cancelled) return;
          if (fresh !== signedIn) {
            if (!fresh) saveSession(login, null);
            setSession(fresh);
          }
          if (fresh) headers = { Authorization: `Bearer ${fresh.accessToken}` };
        }
        // What the host page wants sent with the spec request: cookies, or headers of its own.
        const wanted = optionsRef.current.request;
        const init = { headers: { ...wanted?.headers, ...headers }, credentials: wanted?.credentials };
        const origin = source.kind === 'url' ? new URL(source.url, location.href).origin : location.origin;
        // Files the spec references get the same treatment, but only on the spec's own origin.
        const fetchText = (url: string) => fetchSpec(url, new URL(url, location.href).origin === origin ? init : undefined);
        const custom = optionsRef.current.loadSpec;
        if (source.kind !== 'text' && !source.url) {
          throw new Error('No spec was provided. Pass a `url` or a `spec` to Kagger.mount().');
        }
        const text = source.kind === 'graphql' ? await introspect(source.url) : source.kind === 'url' ? (custom ? asText(await custom(source.url)) : await fetchSpec(source.url, init)) : source.text;
        const base = source.kind !== 'text' ? new URL(source.url, location.href).href : location.href;
        const loaded = await loadDocument(text, base, fetchText);
        if (hasKhmer(text)) ensureKhmerFont(optionsRef.current.khmerFontUrl);
        const doc = loaded.doc;
        const model = restrictModel(loaded.model, { roles: [...(optionsRef.current.roles ?? []), ...(sessionRef.current?.roles ?? [])], showInternal: optionsRef.current.showInternal });
        const lint = optionsRef.current.lint;
        const report = lint ? lintSpec(doc, model, typeof lint === 'object' ? lint : undefined) : null;
        if (cancelled) return;
        const preferred = optionsRef.current.defaultServer;
        let index = 0;
        if (typeof preferred === 'number') {
          index = Math.min(Math.max(0, Math.trunc(preferred)), model.servers.length - 1);
        } else if (typeof preferred === 'string' && preferred && preferred !== 'mock') {
          const url = new URL(preferred, base).toString().replace(/\/+$/, '');
          index = model.servers.findIndex((s) => s.url === url);
          if (index < 0) {
            model.servers.unshift(plainServer(url, 'Default'));
            index = 0;
          }
        }
        setServerIndex(index);
        setState({ status: 'ready', model, report });
        if (!embeddedRef.current) document.title = `${model.title} · Kagger`;
      } catch (err) {
        if (cancelled) return;
        const failure = err as Error & { status?: number; url?: string };
        // The host page hears first: it may redirect to its sign-in, or supply its own wording.
        let message = failure.message;
        try {
          const answer = optionsRef.current.onError?.({ message, status: failure.status, url: failure.url ?? (source.kind === 'text' ? undefined : source.url) });
          if (typeof answer === 'string' && answer) message = answer;
        } catch {
          /* a failing handler must not hide the error */
        }
        setState({ status: 'error', message });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, sessionKey, gated]);

  const model = state.status === 'ready' ? state.model : null;

  // Compare with the previous version, when one was given.
  // One report per step back in time: current vs previous, previous vs the one before, …
  const [changeLog, setChangeLog] = useState<DiffReport[]>([]);
  const [changesError, setChangesError] = useState<string | null>(null);
  const previousKey = options.previous === undefined ? '' : JSON.stringify(options.previous);
  useEffect(() => {
    setChangeLog([]);
    setChangesError(null);
    if (!model || !previousKey) return;
    let cancelled = false;
    (async () => {
      try {
        const given = optionsRef.current.previous!;
        const list = Array.isArray(given) ? given : [given];
        const reports: DiffReport[] = [];
        let newer = model;
        for (const previous of list) {
          const isUrl = typeof previous === 'string' && !/^\s*[{\n]|^\s*(openapi|swagger)\s*:/.test(previous);
          const text = isUrl ? await fetchSpec(previous) : typeof previous === 'string' ? previous : JSON.stringify(previous);
          const base = isUrl ? new URL(previous, location.href).href : location.href;
          const older = (await loadDocument(text, base)).model;
          reports.push(diffModels(older, newer));
          newer = older;
        }
        if (!cancelled) setChangeLog(reports);
      } catch (err) {
        if (!cancelled) setChangesError((err as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [model, previousKey]);
  const report = state.status === 'ready' ? state.report : null;

  const navigate = useCallback((id: string) => {
    setFocusId(id);
    scrollToSection(id);
    // Embedded, the address belongs to the host application; it hears about it as an event.
    if (!embeddedRef.current) history.replaceState(null, '', `#${id}`);
    setActiveId(id);
    setNavOpen(false);
    setDialog(null);
    hostRef.current?.emit('navigate', { section: id });
  }, []);
  const hostRef = useRef<Host | null>(null);
  /** Embedded: a link to `#section` moves within Kagger instead of changing the host's address. */
  const followInPlace = (e: React.MouseEvent) => {
    const link = (e.target as Element).closest?.('a[href^="#"]');
    if (!link || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const id = decodeURIComponent(link.getAttribute('href')!.slice(1));
    if (id === 'kagger-main') rootRef.current?.querySelector<HTMLElement>('#kagger-main')?.focus();
    else if (id) navigate(id);
  };
  // The host can move Kagger to a section, for example from its own router.
  const wantedSection = embedded ? options.section : undefined;
  useEffect(() => {
    if (!wantedSection || !model) return;
    setFocusId(wantedSection);
    scrollToSection(wantedSection);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedSection]);

  // Jump to the section named in the URL once the spec is on screen.
  useEffect(() => {
    if (!model) return;
    if (embeddedRef.current) {
      // The hash is the host's. Start at the section it asked for, if any.
      const wanted = optionsRef.current.section;
      if (wanted) {
        setFocusId(wanted);
        requestAnimationFrame(() => scrollToSection(wanted));
      } else scrollTop();
      return;
    }
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) {
      setFocusId(id);
      requestAnimationFrame(() => scrollToSection(id));
    } else window.scrollTo(0, 0);

    // Also follow hash changes made outside the app (a pasted link, an in-page anchor).
    const onHashChange = (event: HashChangeEvent) => {
      // Read the hash from the event: by now the scroll spy may already have replaced
      // location.hash with the section that scrolled into place (Firefox does this first).
      const next = decodeURIComponent(new URL(event.newURL).hash.slice(1));
      if (!next) return;
      setFocusId(next);
      scrollToSection(next);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [model]);

  // Scroll spy: the active section is the last one whose top has passed the header.
  useEffect(() => {
    if (!model) return;
    let frame = 0;
    const root = rootRef.current;
    const scroller = scrollerOf(root);
    const within: ParentNode = scroller ?? document;
    const update = () => {
      frame = 0;
      let current: string | null = null;
      const base = scroller?.getBoundingClientRect().top ?? 0;
      for (const el of within.querySelectorAll<HTMLElement>('[data-section]')) {
        // Just below where a jump lands a section (80px), so short sections are not skipped over.
        if (el.getBoundingClientRect().top - base > 100) break;
        current = el.dataset.section ?? null;
      }
      const atBottom = scroller
        ? scroller.clientHeight + scroller.scrollTop >= scroller.scrollHeight - 2
        : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) {
        const all = within.querySelectorAll<HTMLElement>('[data-section]');
        current = all[all.length - 1]?.dataset.section ?? current;
      }
      setActiveId((prev) => {
        const next = current ?? 'intro';
        if (prev !== next) {
          if (scroller) hostRef.current?.emit('section', { section: next });
          else history.replaceState(null, '', `#${next}`);
        }
        return next;
      });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const source: HTMLElement | Window = scroller ?? window;
    source.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      source.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [model]);

  // Global shortcuts: Cmd/Ctrl+K or "/" opens search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Embedded, the shortcuts are Kagger's only while the focus is inside it.
      if (embeddedRef.current && !rootRef.current?.contains(e.target as Node)) return;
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
    if (!embeddedRef.current) history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}`);
    setSource(next);
    setDialog(null);
  };

  const saveAuth = (next: AuthValues) => {
    if (!env || !specKey) return;
    const all = { ...authByEnv, [env.id]: next };
    setAuthByEnv(all);
    try {
      sessionStorage.setItem(`kagger.auth.${specKey}`, JSON.stringify(all));
    } catch {
      /* storage unavailable */
    }
    setDialog(null);
    host.emit('auth-saved', { schemes: Object.keys(next).filter((key) => next[key]?.trim()) });
  };

  /** Keeps a token the moment a sign-in returns it, so closing the dialog cannot lose it. */
  const keepToken = (schemeKey: string, token: string) => {
    if (!env || !specKey) return;
    setAuthByEnv((current) => {
      const all = { ...current, [env.id]: { ...current[env.id], [schemeKey]: token } };
      try {
        sessionStorage.setItem(`kagger.auth.${specKey}`, JSON.stringify(all));
      } catch {
        /* storage unavailable */
      }
      return all;
    });
    host.emit('auth-saved', { schemes: [schemeKey] });
  };

  const selectEnv = (id: string) => {
    setEnvId(id);
    if (storageKey) saveEnvironments(storageKey, { custom: customEnvs, selected: id, variables: serverVars });
  };
  const saveCustomEnvs = (next: CustomEnvironment[], variables: Record<string, Record<string, string>>) => {
    setServerVars(variables);
    // Credentials of removed environments go with them.
    const removed = customEnvs.filter((e) => !next.some((n) => n.id === e.id));
    if (removed.length && specKey) {
      const kept = Object.fromEntries(Object.entries(authByEnv).filter(([id]) => !removed.some((e) => e.id === id)));
      setAuthByEnv(kept);
      try {
        sessionStorage.setItem(`kagger.auth.${specKey}`, JSON.stringify(kept));
      } catch {
        /* storage unavailable */
      }
    }
    setCustomEnvs(next);
    // If the environment in use was removed, fall back to the spec's default.
    const selected = envId && (envId.startsWith('server:') || next.some((e) => e.id === envId)) ? envId : null;
    setEnvId(selected);
    if (storageKey) saveEnvironments(storageKey, { custom: next, selected, variables });
    setDialog(null);
  };

  // Everything remembered is kept per spec. Credentials always use `specKey`
  // (tab-only storage); `storageKey` is null when `persist` is off.
  const specKey = useMemo(
    () =>
      model
        ? specStorageKey(
            options.specs?.[api]
              ? `api:${options.specs[api].name}`
              : source.kind !== 'text' ? new URL(source.url, location.href).href : `inline:${model.title}`,
          )
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, source, api],
  );
  const storageKey = options.persist === false ? null : specKey;
  useEffect(() => {
    setAuthByEnv(specKey ? loadAuth(specKey) : {});
    const saved = storageKey ? loadEnvironments(storageKey) : { custom: [], selected: null, variables: {} };
    setCustomEnvs(saved.custom);
    setEnvId(saved.selected ?? (optionsRef.current.mock && optionsRef.current.defaultServer === 'mock' ? MOCK_ENV : null));
    setServerVars(saved.variables ?? {});
  }, [specKey, storageKey]);

  // The spec's servers are the built-in environments; visitors can add their own.
  const environments = useMemo<Environment[]>(
    () => [
      ...(model?.servers ?? []).map((s) => {
        // The id stays tied to the default URL, so changing a variable keeps the credentials.
        const url = serverUrl(s, serverVars[s.url]);
        return { id: `server:${s.url}`, name: s.description || url, url, builtIn: true };
      }),
      ...(options.mock ? [{ id: MOCK_ENV, name: 'Mock (in this browser)', url: MOCK_URL, builtIn: true }] : []),
      ...customEnvs.map((e) => ({ ...e, builtIn: false })),
    ],
    [model, customEnvs, serverVars, options.mock],
  );
  const env: Environment | undefined =
    environments.find((e) => e.id === envId) ?? environments[Math.min(serverIndex, environments.length - 1)];
  const auth = (env && authByEnv[env.id]) || NO_AUTH;
  const [sent, setSent] = useState<HistoryEntry[]>([]);
  const [restore, setRestore] = useState<HistoryEntry | null>(null);
  const [collection, setCollection] = useState<SavedRequest[]>([]);
  const updateCollection = useCallback(
    (change: (list: SavedRequest[]) => SavedRequest[]) => {
      if (!storageKey) return;
      setCollection((list) => {
        const next = change(list);
        saveCollection(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );
  const saveRequest = useCallback(
    (opId: string, name: string, values: SavedRequest['values'], extras: Pick<SavedRequest, 'checks' | 'captures'>) =>
      updateCollection((list) => [newRequest(name, opId, values, extras), ...list]),
    [updateCollection],
  );
  useEffect(() => {
    setCollection(storageKey ? loadCollection(storageKey) : []);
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
  // A request picked for one spec must not be restored into another.
  useEffect(() => setRestore(null), [model]);
  const pickHistory = (entry: HistoryEntry) => {
    // A copy, so picking the same entry twice still counts as a new request to restore.
    setRestore({ ...entry });
    navigate(`op-${entry.opId}`);
  };
  const pickSaved = (request: SavedRequest) => {
    const op = model?.operations.find((o) => o.id === request.opId);
    if (!op) return;
    setRestore(asRestore(request, op));
    navigate(`op-${op.id}`);
  };
  const deleteSaved = async (request: SavedRequest) => {
    const confirmed = await confirmAction({
      title: t('Delete “{name}”?', { name: request.name }),
      message: t('The saved request is removed from this browser. It cannot be undone.'),
      confirmLabel: t('Delete request'),
      tone: 'danger',
    });
    if (confirmed) updateCollection((list) => list.filter((r) => r.id !== request.id));
  };
  const importRequests = (text: string) => {
    const { added, skipped } = importFromText(text, model?.operations ?? []);
    if (added.length) updateCollection((list) => [...added, ...list]);
    return { added: added.length, skipped };
  };
  const exportRequests = () => {
    if (!model) return;
    const file = new Blob([JSON.stringify(exportCollection(model.title, collection, model.operations), null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = `${model.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'api'}-requests.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  /** Runs every saved request in order against the current environment. */
  const runSaved = async (onStep: (step: StepResult) => void): Promise<RunReport | null> => {
    if (!model || !env) return null;
    // Oldest first: requests are saved newest-first, but were written in the order they should run.
    const ordered = [...collection].reverse();
    const changing = ordered.filter((r) => {
      const method = model.operations.find((o) => o.id === r.opId)?.method;
      return method && !['get', 'head', 'options'].includes(method);
    }).length;
    if (changing && env.id !== MOCK_ENV) {
      const confirmed = await confirmAction({
        title: t('Run {n} saved requests against {server}?', { n: ordered.length, server: env.name }),
        message: t('{n} of them can create, change or delete data on the real server.', { n: changing }),
        subject: env.url,
        confirmLabel: t('Run requests'),
        tone: 'danger',
      });
      if (!confirmed) return null;
    }
    return runCollection(ordered, {
      model,
      serverUrl: env.url,
      variables: readVariables(`${specKey}.${env.id}`),
      auth: await freshAuth(),
      send: async (request) => {
        const op = model.operations.find((o) => request.url.startsWith(env.url) && o.method === request.method.toLowerCase()) ?? model.operations[0];
        const prepared = await prepare(request, op);
        return env.id === MOCK_ENV ? mockSend(prepared) : sendRequest(prepared);
      },
      onStep,
    });
  };
  const clearHistory = async () => {
    const confirmed = await confirmAction({
      title: t('Clear request history?'),
      message: t('This removes the history of {n} sent requests for this API from this browser. It cannot be undone.', { n: sent.length }),
      confirmLabel: t('Clear history'),
      tone: 'danger',
    });
    if (!confirmed) return;
    setSent([]);
    if (storageKey) saveHistory(storageKey, []);
    setDialog(null);
  };

  const mockSend = useCallback(
    async (request: BuiltRequest): Promise<LiveResponse> => {
      const started = performance.now();
      const answer = mockResponse(model!, {
        method: request.method,
        url: request.url.slice(MOCK_URL.length) || '/',
        headers: Object.fromEntries(Object.entries(request.headers).map(([k, v]) => [k.toLowerCase(), v])),
      });
      // A short pause, so the console behaves as it would against a real server.
      await new Promise((done) => setTimeout(done, 120));
      return {
        status: answer.status,
        statusText: STATUS_TEXT[answer.status] ?? '',
        ms: Math.round(performance.now() - started),
        size: new Blob([answer.body]).size,
        contentType: answer.headers['Content-Type'] ?? '',
        headers: Object.entries(answer.headers).map(([k, v]) => [k.toLowerCase(), v] as [string, string]),
        kind: 'text',
        body: answer.body,
      };
    },
    [model],
  );

  // What each OAuth sign-in left behind for renewing its token, per environment and scheme.
  const grants = useRef<Record<string, Record<string, OAuthGrant>>>({});
  useEffect(() => {
    try {
      grants.current = specKey ? JSON.parse(sessionStorage.getItem(`kagger.oauth.grants.${specKey}`) ?? '{}') : {};
    } catch {
      grants.current = {};
    }
  }, [specKey]);
  const saveGrants = () => {
    try {
      if (specKey) sessionStorage.setItem(`kagger.oauth.grants.${specKey}`, JSON.stringify(grants.current));
    } catch {
      /* storage unavailable: renewal works for this page only */
    }
  };
  const envIdRef = useRef<string | null>(null);
  envIdRef.current = env?.id ?? null;
  const authRef = useRef(auth);
  authRef.current = auth;
  const storeGrant = useCallback((schemeKey: string, grant: OAuthGrant) => {
    const id = envIdRef.current;
    if (!id) return;
    grants.current = { ...grants.current, [id]: { ...grants.current[id], [schemeKey]: grant } };
    saveGrants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startSignIn = async () => {
    if (!login) return;
    setSignInState({ busy: true });
    try {
      setSession(await signIn(login));
      setSignInState({ busy: false });
      hostRef.current?.emit('sign-in', {});
    } catch (err) {
      setSignInState({ busy: false, error: (err as Error).message });
    }
  };
  const signOut = () => {
    if (!login) return;
    saveSession(login, null);
    setSession(null);
    // The console must not keep sending a token the visitor has given up.
    if (login.scheme && envIdRef.current) keepToken(login.scheme, '');
    hostRef.current?.emit('sign-out', {});
  };
  // The visitor's token doubles as the credential for one of the spec's schemes, when asked.
  const signedInToken = session?.accessToken;
  useEffect(() => {
    if (!login?.scheme || !session || !model?.securitySchemes.some((s) => s.key === login.scheme) || !env) return;
    if (authRef.current[login.scheme] === session.accessToken) return;
    keepToken(login.scheme, session.accessToken);
    storeGrant(login.scheme, { refreshToken: session.refreshToken, tokenUrl: session.tokenUrl, clientId: login.clientId, clientSecret: '', expiresAt: session.expiresAt });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedInToken, model, env?.id]);

  /** The current credentials, after renewing any OAuth token that has expired (or is about to). */
  const freshAuth = useCallback(async (): Promise<AuthValues> => {
    const id = envIdRef.current;
    let current = authRef.current;
    if (!id || !specKey) return current;
    for (const [schemeKey, grant] of Object.entries(grants.current[id] ?? {})) {
      const due = grant.expiresAt !== undefined && grant.expiresAt - Date.now() < 30_000;
      if (!due || !grant.refreshToken || !grant.tokenUrl || !current[schemeKey]) continue;
      try {
        const token = await refreshOAuthToken(grant.tokenUrl, grant.refreshToken, grant);
        current = { ...current, [schemeKey]: token.accessToken };
        grants.current[id][schemeKey] = { ...grant, refreshToken: token.refreshToken ?? grant.refreshToken, expiresAt: token.expiresIn ? Date.now() + token.expiresIn * 1000 : undefined };
      } catch {
        // Renewal failed: stop trying, and send with the old token so the server's answer says why.
        grants.current[id][schemeKey] = { ...grant, refreshToken: undefined };
      }
    }
    if (current !== authRef.current) {
      saveGrants();
      setAuthByEnv((all) => {
        const next = { ...all, [id]: current };
        try {
          sessionStorage.setItem(`kagger.auth.${specKey}`, JSON.stringify(next));
        } catch {
          /* storage unavailable */
        }
        return next;
      });
    }
    return current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specKey]);

  /** Last-moment changes to a request: AWS signing for schemes that use it, then the integrator's hook. */
  const prepare = useCallback(
    async (request: BuiltRequest, op: Operation): Promise<BuiltRequest> => {
      let next = request;
      const awsScheme = model?.securitySchemes.find((s) => s.aws && op.security.some((keys) => keys.includes(s.key)) && authRef.current[s.key]?.trim());
      if (awsScheme) {
        const credentials = parseAwsCredentials(authRef.current[awsScheme.key]);
        if (!credentials) throw new Error('Enter the AWS credentials as accessKeyId:secretAccessKey (add :sessionToken for temporary ones).');
        const guessed = awsScope(new URL(next.url, location.href).host);
        const region = awsScheme.aws!.region ?? guessed?.region;
        const service = awsScheme.aws!.service ?? guessed?.service ?? 'execute-api';
        if (!region) throw new Error('The AWS region could not be worked out from the server address. Add it to the scheme as x-kagger-sigv4: { region: … }.');
        if (next.formFields || next.file) throw new Error('Signing form and file bodies with AWS Signature V4 is not supported yet.');
        const signed = await signAwsV4({ method: next.method, url: new URL(next.url, location.href).href, headers: next.headers, body: next.body }, credentials, { region, service });
        next = { ...next, headers: { ...next.headers, ...signed } };
      }
      const hook = optionsRef.current.onRequest;
      if (hook) {
        const changed = await hook({ method: next.method, url: next.url, headers: { ...next.headers }, body: next.body });
        if (changed) next = { ...next, method: changed.method, url: changed.url, headers: changed.headers, body: next.formFields || next.file ? next.body : changed.body };
      }
      return next;
    },
    [model],
  );

  const openAuth = useCallback(() => setDialog('auth'), []);
  const closeDialog = useCallback(() => setDialog(null), []);

  // Which requests ask before sending: DELETE everywhere by default, plus anything
  // that changes data on a server the integrator marked (e.g. "production").
  const rules = options.confirmRequests;
  const guardMethods = useMemo(
    () => new Set(rules === false ? [] : (rules?.methods ?? ['delete']).map((m) => m.toLowerCase())),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rules === false ? 'off' : (rules?.methods ?? ['delete']).join(',')],
  );
  const guardedServer =
    rules && env && (rules.servers ?? []).some((needle) => `${env.name} ${env.url}`.toLowerCase().includes(needle.toLowerCase()))
      ? env.name
      : null;
  const guard = useMemo(() => ({ methods: guardMethods, guardedServer }), [guardMethods, guardedServer]);
  // Printing needs every section on the page: lazy sections and collapsed schemas listen
  // for `beforeprint`, so announce it first and give them a moment to render.
  const printReference = () => {
    window.dispatchEvent(new Event('beforeprint'));
    setTimeout(() => window.print(), 400);
  };
  // Fonts and corner radius, when the page asked for its own.
  const themeVars = useMemo(
    () =>
      ({
        ...(accent ? { '--accent': accent } : {}),
        ...(options.font ? { '--sans': options.font } : {}),
        ...(options.monoFont ? { '--mono': options.monoFont } : {}),
        ...(typeof options.radius === 'number' ? { '--radius': `${options.radius}px`, '--radius-sm': `${Math.max(0, options.radius - 1)}px`, '--radius-lg': `${options.radius + 2}px` } : {}),
      }) as React.CSSProperties,
    [accent, options.font, options.monoFont, options.radius],
  );

  // What sections need from the embedding page: feedback, edit links and event reporting.
  const host = useMemo<Host>(() => {
    const emit: Host['emit'] = (name, detail = {}) => {
      try {
        optionsRef.current.onEvent?.(name, detail);
      } catch {
        /* a failing listener must not break the page */
      }
      window.dispatchEvent(new CustomEvent('kagger:event', { detail: { name, ...detail } }));
    };
    const { feedback, editUrl } = options;
    return {
      emit,
      sendFeedback: feedback
        ? async (answer) => {
            const payload = { ...answer, api: modelRef.current?.title ?? '', version: modelRef.current?.version ?? '', page: location.origin + location.pathname + location.hash };
            emit('feedback', { operationId: answer.operationId, method: answer.method, path: answer.path, helpful: answer.helpful });
            if (typeof feedback === 'function') await feedback(payload);
            else {
              const res = await fetch(feedback, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), keepalive: true });
              if (!res.ok) throw new Error(String(res.status));
            }
          }
        : undefined,
      editLink: editUrl
        ? (endpoint) => safeLink(editUrl.replace(/\{(operationId|method|path|tag)\}/g, (_m, key: 'operationId' | 'method' | 'path' | 'tag') => encodeURIComponent(endpoint[key] ?? ''))) ?? ''
        : undefined,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.feedback, options.editUrl]);
  const modelRef = useRef(model);
  modelRef.current = model;
  hostRef.current = host;
  useEffect(() => {
    if (model) host.emit('spec-loaded', { title: model.title, version: model.version, operations: model.operations.length });
  }, [model, host]);

  /** `@try operationId` in a guide page: a card that opens that endpoint's console. */
  const guideDirective = useCallback(
    (name: string, argument: string) => {
      if (name !== 'try' || !model) return null;
      const op = model.operations.find((o) => o.operationId === argument || o.id === argument);
      if (!op) return <p className="try-card try-missing">No endpoint named “{argument}” in this API.</p>;
      return (
        <div className="try-card">
          <span className={`method pill m-${op.method}`}>{op.verb ?? op.method}</span>
          <span className="try-main">
            <strong>{op.summary ?? op.path}</strong>
            <code>{op.path}</code>
          </span>
          {tryIt && op.kind === 'operation' ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-testid={`guide-try-${op.id}`}
              onClick={() => {
                // Restoring an empty request opens the console with the spec's examples.
                setRestore({ id: `guide-${Date.now()}`, opId: op.id, method: op.method, path: op.path, url: '', time: Date.now(), status: 0, statusText: '', ms: 0, size: 0, contentType: '', body: '', values: { params: {}, body: '', contentType: null, form: {} } });
                navigate(`op-${op.id}`);
              }}
            >
              {translate('Try it')}
            </button>
          ) : (
            <a className="btn btn-outline btn-sm" href={`#op-${op.id}`}>
              View
            </a>
          )}
        </div>
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, tryIt],
  );
  const showSchemas = options.schemas !== false;
  const schemaLinks = useMemo(
    () => new Map(showSchemas ? model?.schemas.map((s) => [s.name, `schema-${s.slug}`] as const) : []),
    [model, showSchemas],
  );
  const searchItems = useMemo(() => (model ? buildSearchIndex(model, showSchemas, pages) : []), [model, showSchemas, pages]);
  const lazy = (model?.operations.length ?? 0) > LAZY_THRESHOLD;
  const eagerIds = useMemo(
    () => new Set(model?.groups.flatMap((g) => g.operations).slice(0, EAGER_SECTIONS).map((op) => op.id)),
    [model],
  );
  const authCount = model ? model.securitySchemes.filter((s) => auth[s.key]?.trim()).length : 0;

  return (
    <div
      ref={rootRef}
      className={`kagger app ${embedded ? 'is-embedded' : ''} ${navOpen ? 'nav-open' : ''} ${accent ? 'custom-accent' : ''} ${options.density === 'compact' ? 'density-compact' : ''}`}
      data-theme={theme}
      lang={activeLocale}
      style={themeVars}
      onClickCapture={embedded ? followInPlace : undefined}
    >
      <div className="kagger-scroll">
      <a
        className="skip-link"
        href="#kagger-main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('kagger-main')?.focus();
        }}
      >
        {t('Skip to content')}
      </a>
      <header className="topbar">
        <button
          type="button"
          className="icon-btn nav-toggle"
          onClick={() => setNavOpen((v) => !v)}
          aria-label="Navigation"
          aria-expanded={navOpen}
          aria-controls="kagger-nav"
        >
          <MenuIcon />
        </button>
        <a className="brand" href="#intro" onClick={(e) => (e.preventDefault(), navigate('intro'))}>
          {customLogo && !cobrand ? <img className="brand-logo" src={customLogo} alt="" /> : <Logo />}
          <span>{options.title ?? 'Kagger'}</span>
          {/* Co-branded: the Kagger mark and name, then "×", then the custom logo. */}
          {customLogo && cobrand && (
            <>
              <i className="brand-times" aria-hidden="true">
                ×
              </i>
              <img className="brand-logo" src={customLogo} alt="" />
            </>
          )}
        </a>

        {options.specs && options.specs.length > 1 && (
          <Select
            className="api-switch"
            label="API"
            testId="api-switch"
            value={String(api)}
            options={options.specs.map((s, i) => ({ value: String(i), label: s.name }))}
            onChange={(value) => switchApi(Number(value))}
          />
        )}
        <button type="button" className="search-trigger" onClick={() => setDialog('search')} disabled={!model}>
          <SearchIcon />
          <span>{t('Search')}</span>
          <kbd>{IS_MAC ? '⌘K' : 'Ctrl K'}</kbd>
        </button>

        <div className="topbar-actions">
          {model && env && (
            <div className="server-picker" title="Base URL and credentials used for requests and code samples">
              <span id="kagger-env-label">{tryIt ? t('Environment') : t('Server')}</span>
              {tryIt || environments.length > 1 ? (
                <Select
                  variant="bare"
                  label={tryIt ? 'Environment' : 'Server'}
                  testId="environment"
                  value={env.id}
                  options={[
                    ...environments.map((e) => ({ value: e.id, label: e.name, hint: e.name === e.url ? undefined : e.url })),
                    ...(tryIt
                      ? [
                          { value: MANAGE, label: t('Manage environments…'), separated: true },
                          { value: VARIABLES, label: t('Variables…') },
                        ]
                      : []),
                  ]}
                  onChange={(id) => (id === MANAGE ? setDialog('envs') : id === VARIABLES ? setDialog('vars') : selectEnv(id))}
                />
              ) : (
                <code>{env.url}</code>
              )}
            </div>
          )}
          {tryIt && model && model.securitySchemes.length > 0 && (
            <button type="button" className={`btn ${authCount ? 'btn-soft' : 'btn-outline'}`} onClick={openAuth} data-testid="authorize">
              <LockIcon />
              <span className="btn-label">{authCount ? t('Authorized') : t('Authorize')}</span>
            </button>
          )}
          {tryIt && storageKey && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setDialog('history')}
              aria-label={`Saved requests and history (${collection.length} saved, ${sent.length} sent)`}
              title="Saved requests and history"
              data-testid="history"
            >
              <ClockIcon />
            </button>
          )}
          {options.allowOpenSpec && (
            <button type="button" className="btn btn-outline" onClick={() => setDialog('open')}>
              <FileIcon />
              <span className="btn-label">{t('Open spec')}</span>
            </button>
          )}
          {(options.links ?? []).map((link) => {
            const href = safeLink(link.href);
            return href ? (
              <a key={link.href} className="topbar-link" href={href} target="_blank" rel="noopener noreferrer">
                {link.label}
              </a>
            ) : null;
          })}
          {login &&
            (session ? (
              <span className="session" data-testid="session">
                <span className="session-name">{session.name || t('Signed in')}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={signOut} data-testid="sign-out">
                  {t('Sign out')}
                </button>
              </span>
            ) : (
              !gated && (
                <button type="button" className="btn btn-outline" onClick={startSignIn} disabled={signInState.busy} data-testid="sign-in">
                  {signInState.busy ? t('Waiting…') : t('Sign in')}
                </button>
              )
            ))}
          {options.languageSwitcher && (
            <Select
              variant="bare"
              className="language-switch"
              label="Language"
              testId="language"
              value={activeLocale}
              options={LOCALES.map((l) => ({ value: l.id, label: l.label }))}
              onChange={(next) => {
                saveLocale(next);
                setChosenLocale(next);
                hostRef.current?.emit('locale', { locale: next });
              }}
            />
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

      {model && <Sidebar model={model} pages={pages} activeId={activeId} onNavigate={navigate} showSchemas={showSchemas} labels={options.navLabels ?? 'summary'} />}
      {navOpen && <div className="nav-scrim" onClick={() => setNavOpen(false)} />}

      <HostContext.Provider value={host}>
      <SchemaLinks.Provider value={schemaLinks}>
      <main className={`main ${model ? '' : 'main-center'}`} id="kagger-main" tabIndex={-1}>
        {state.status === 'loading' && <p className="state">{t('Loading spec…')}</p>}

        {state.status === 'signin' && (
          <div className="state state-error" data-testid="sign-in-gate">
            <h1>{t('Sign in to read this reference')}</h1>
            <p>{t('These docs are for people with an account. You will be taken to the sign-in page and brought back here.')}</p>
            <div className="state-actions">
              <button type="button" className="btn btn-primary" onClick={startSignIn} disabled={signInState.busy} data-testid="sign-in">
                {signInState.busy ? t('Waiting…') : t('Sign in')}
              </button>
            </div>
            {signInState.error && (
              <p className="form-error" role="alert">
                {signInState.error}
              </p>
            )}
          </div>
        )}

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

        {model && env && (
          <>
            <section className="intro" id="intro" data-section="intro">
              <div className="intro-eyebrow">
                {model.version && <span className="badge badge-accent">v{model.version.replace(/^v/i, '')}</span>}
                <span className="badge">{model.specVersion}</span>
                <span className="badge">
                  {t(model.operations.length === 1 ? '{n} endpoint' : '{n} endpoints', { n: model.operations.length })}
                </span>
                <button type="button" className="badge badge-button print-button" onClick={printReference} data-testid="print">
                  {t('Print / PDF')}
                </button>
                {report && (
                  <button
                    type="button"
                    className={`badge badge-button lint-${report.counts.error ? 'error' : report.counts.warning ? 'warning' : 'ok'}`}
                    onClick={() => setDialog('lint')}
                    data-testid="lint-open"
                  >
                    Spec health: {summarize(report.counts)}
                  </button>
                )}
              </div>
              <h1>{model.title}</h1>
              <Markdown source={model.description} className="intro-desc" headingLevel={2} />
              {changesError && (
                <p className="changes-error" role="status">
                  The previous version could not be loaded for comparison: {changesError}
                </p>
              )}
              {changeLog.map((changes, step) => (
                <details className="changes" key={step} open={step === 0 && changes.counts.breaking > 0} data-testid={step === 0 ? 'changes' : `changes-${step}`}>
                  <summary>
                    <strong>
                      {step === 0 ? t('What changed') : (changes.to || t('What changed'))}{changes.from ? ` · ${changes.from} → ${changes.to}` : ''}
                    </strong>
                    <span className={changes.counts.breaking ? 'changes-breaking' : ''}>{summarizeDiff(changes.counts)}</span>
                  </summary>
                  {(['breaking', 'deprecated', 'changed', 'added'] as const).map((kind) => {
                    const group = changes.changes.filter((c) => c.kind === kind);
                    if (!group.length) return null;
                    return (
                      <div key={kind} className={`lint-group changes-${kind}`}>
                        <h3>
                          {CHANGE_HEADINGS[kind]} <span>{group.length}</span>
                        </h3>
                        <ul>
                          {group.map((change, i) => (
                            <li key={i}>
                              {change.sectionId ? (
                                <a className="lint-where" href={`#${change.sectionId}`}>
                                  {change.where}
                                </a>
                              ) : (
                                <span className="lint-where">{change.where}</span>
                              )}
                              <span className="lint-message">{change.message.replace(/`/g, '')}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </details>
              ))}
            </section>

            {pages.map((page) => (
              <section className="page" key={page.slug} id={`page-${page.slug}`} data-section={`page-${page.slug}`}>
                <h2>
                  {page.title}
                  <CopyLinkButton sectionId={`page-${page.slug}`} what="this page" />
                </h2>
                <Markdown source={page.markdown} className="page-body" headingLevel={3} directive={guideDirective} />
              </section>
            ))}

            {model.groups.map((group) => (
              <div className="group" key={group.slug}>
                <header className="group-head" id={`tag-${group.slug}`} data-section={`tag-${group.slug}`}>
                  <h2>
                    {group.name}
                    <CopyLinkButton sectionId={`tag-${group.slug}`} what="this group" />
                  </h2>
                  <Markdown source={group.description} className="group-desc" headingLevel={3} />
                </header>
                {group.operations.map((op) => (
                  <LazyOperation
                    // Keyed by spec as well, so loading another spec never inherits the console
                    // state of a same-named endpoint from the previous one.
                    key={`${specKey}:${op.id}`}
                    eager={!lazy || eagerIds.has(op.id)}
                    op={op}
                    serverUrl={env.url}
                    schemes={model.securitySchemes}
                    auth={auth}
                    onAuthorize={openAuth}
                    tryIt={tryIt}
                    guard={guard}
                    varScope={`${specKey}.${env.id}`}
                    storageKey={storageKey}
                    onSent={recordSent}
                    restore={restore?.opId === op.id ? restore : null}
                    onSaveRequest={saveRequest}
                    mockSend={env.id === MOCK_ENV ? mockSend : null}
                    freshAuth={freshAuth}
                    prepare={prepare}
                  />
                ))}
              </div>
            ))}

            {!model.operations.length && <p className="state">This spec does not define any endpoints.</p>}

            {showSchemas && model.schemas.length > 0 && (
              <div className="group">
                <header className="group-head" id="schemas" data-section="schemas">
                  <h2>{t('Schemas')}</h2>
                  <div className="group-desc md">
                    <p>{t('The data models this API sends and receives.')}</p>
                  </div>
                </header>
                <div className="schema-sections">
                  {model.schemas.map((entry) => (
                    <SchemaSection
                      key={entry.slug}
                      entry={entry}
                      defaultOpen={model.schemas.length <= OPEN_SCHEMAS_LIMIT}
                      focused={focusId === `schema-${entry.slug}`}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {model && options.footer && (
          <footer className="page-footer">
            <Markdown source={options.footer} headingLevel={4} />
          </footer>
        )}
      </main>
      </SchemaLinks.Provider>
      </HostContext.Provider>

      {dialog === 'search' && model && (
        <CommandPalette
          index={searchItems}
          onSelect={(id, query) => {
            host.emit('search', { query, section: id });
            navigate(id);
          }}
          onClose={closeDialog}
        />
      )}
      {dialog === 'auth' && model && (
        <AuthDialog
          schemes={model.securitySchemes}
          auth={auth}
          environment={environments.length > 1 ? env?.name : undefined}
          oauthDefaults={options.oauth}
          onGrant={storeGrant}
          onToken={keepToken}
          onSave={saveAuth}
          onClose={closeDialog}
        />
      )}
      {dialog === 'envs' && (
        <EnvironmentsDialog
          servers={model?.servers ?? []}
          variables={serverVars}
          custom={customEnvs}
          onSave={saveCustomEnvs}
          onClose={closeDialog}
        />
      )}
      {dialog === 'lint' && report && <LintDialog report={report} onPick={navigate} onClose={closeDialog} />}
      {dialog === 'vars' && env && <VariablesDialog scope={`${specKey}.${env.id}`} environment={env.name} onClose={closeDialog} />}
      {dialog === 'history' && (
        <RequestsDialog
          saved={collection}
          operations={model?.operations ?? []}
          onPickSaved={pickSaved}
          onDeleteSaved={(request) => void deleteSaved(request)}
          onImport={importRequests}
          onExport={exportRequests}
          onRun={runSaved}
          entries={sent.filter((e) => model?.operations.some((op) => op.id === e.opId))}
          onPick={pickHistory}
          onClear={() => void clearHistory()}
          onClose={closeDialog}
        />
      )}
      </div>
      <ConfirmHost />
      {dialog === 'open' && (
        <OpenSpecDialog current={source} sampleUrl={sampleUrl} onOpen={openSpec} onClose={closeDialog} />
      )}
    </div>
  );
}
