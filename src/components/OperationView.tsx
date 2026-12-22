import { PluginSlot } from './PluginSlot';
import type { PluginOperation, PluginResponse } from '../lib/plugins';
import { ChannelConsole } from './ChannelConsole';
import { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { HostContext } from '../lib/host';
import { exampleFromSchema } from '../lib/example';
import type { Callback, Operation, Param, SecurityScheme } from '../lib/openapi';
import {
  bodyMode,
  bodyValues,
  buildRequest,
  formFieldsOf,
  initialValues,
  missingRequired,
  paramKey,
  sendRequest,
  type AuthValues,
  type BuiltRequest,
  type LiveResponse,
  type TryValues,
} from '../lib/request';
import { setLanguage, useLanguage } from '../lib/prefs';
import { LANGS, renderSnippet, type Lang } from '../lib/snippets';
import { useT } from '../lib/i18n';
import { checksFrom, type Check } from '../lib/runner';
import { validateResponse, type Validation } from '../lib/validate';
import { applyVariables, loadCaptureRules, readPath, saveCaptureRules, setVariable, useVariables, type CaptureRule } from '../lib/variables';
import {
  historyEntry,
  loadValues,
  responseFromHistory,
  saveValues,
  toSaved,
  type HistoryEntry,
  type SavedValues,
} from '../lib/storage';
import { CodeCard, CopyLinkButton, CopyTextButton, Tabs } from './CodeBlock';
import { CaptureForm } from './Capture';
import { JsonEditor } from './JsonEditor';
import { confirmAction, promptAction } from './Confirm';
import { DatePicker, FilePicker, Select } from './Controls';
import { ChevronIcon, LockIcon, PlayIcon } from './Icons';
import { Markdown } from './Markdown';
import { Field, SchemaView } from './SchemaView';

export function statusClass(status: string | number): string {
  const first = String(status)[0];
  return first === '2' ? 's-ok' : first === '3' ? 's-redirect' : first === '4' ? 's-client' : first === '5' ? 's-server' : 's-other';
}

export function PathText({ path }: { path: string }) {
  return (
    <>
      {path.split(/(\{[^}]+\})/).map((part, i) =>
        part.startsWith('{') ? (
          <span key={i} className="path-param">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Titles are translation keys; see lib/i18n. */
const PARAM_GROUPS: { in: Param['in']; title: string }[] = [
  { in: 'path', title: 'Path parameters' },
  { in: 'query', title: 'Query parameters' },
  { in: 'header', title: 'Headers' },
  { in: 'cookie', title: 'Cookies' },
];

const formatSize = (bytes: number) =>
  bytes < 1000 ? `${bytes} B` : bytes < 1e6 ? `${(bytes / 1000).toFixed(1)} kB` : `${(bytes / 1e6).toFixed(1)} MB`;

export function timeAgo(time: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (seconds < 45) return 'just now';
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86400)} d ago`;
}

function prettyBody(res: LiveResponse): { text: string; json: boolean } {
  if (!res.body) return { text: '', json: false };
  try {
    return { text: JSON.stringify(JSON.parse(res.body), null, 2), json: true };
  } catch {
    return { text: res.body, json: false };
  }
}

const isDateFormat = (schema: { format?: string } | undefined) => schema?.format === 'date' || schema?.format === 'date-time';

const toCode = (value: unknown) => ({
  code: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  json: typeof value !== 'string',
});

/** A request the API sends back to a URL the caller supplied. */
function CallbackItem({ callback }: { callback: Callback }) {
  const [open, setOpen] = useState(false);
  const media = callback.requestBody?.content[0];
  return (
    <div className={`response ${open ? 'is-open' : ''}`}>
      <button type="button" className="response-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className={`method m-${callback.method}`}>{callback.method}</span>
        <span className="response-desc">
          <strong className="callback-name">{callback.name}</strong>
          <code className="callback-url">{callback.expression}</code>
        </span>
        <span className="response-chevron">
          <ChevronIcon />
        </span>
      </button>
      {open && (
        <div className="response-body callback-body">
          <Markdown source={callback.description ?? callback.summary} className="field-desc" />
          {media?.schema && (
            <>
              <p className="callback-label">Payload · {media.contentType}</p>
              <SchemaView schema={media.schema} />
            </>
          )}
          {callback.responses.length > 0 && (
            <>
              <p className="callback-label">Expected responses</p>
              <ul className="callback-responses">
                {callback.responses.map((r) => (
                  <li key={r.status}>
                    <span className={`status ${statusClass(r.status)}`}>{r.status}</span>
                    <span>{r.description}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const VALIDATION_MARK: Record<Validation['result'], string> = { match: '✓', mismatch: '!', undocumented: '?', unchecked: '–' };

/** Says whether a live response fits what the spec documents, listing any differences. */
function ValidationNotice({ validation }: { validation: Validation }) {
  const label = (
    <>
      <span className="validation-mark" aria-hidden="true">
        {VALIDATION_MARK[validation.result]}
      </span>
      {validation.summary}
    </>
  );
  if (!validation.issues.length) return <div className={`validation is-${validation.result}`}>{label}</div>;
  return (
    <details className={`validation is-${validation.result}`} open>
      <summary>{label}</summary>
      <ul>
        {validation.issues.map((issue, i) => (
          <li key={i}>
            <code>{issue.path || 'body'}</code> {issue.message}
          </li>
        ))}
        {validation.truncated && <li>…and more. Only the first {validation.issues.length} are listed.</li>}
      </ul>
    </details>
  );
}

/** The edit link and the "Was this helpful?" prompt under an endpoint, when the page asked for them. */
/** What a plugin is told about an endpoint: the stable facts, not Kagger's internal model. */
const pluginOperation = (op: Operation): PluginOperation => ({ operationId: op.operationId, method: op.method, path: op.path, tags: op.tags, summary: op.summary, deprecated: Boolean(op.deprecated), extensions: op.extensions });

function EndpointFooter({ op }: { op: Operation }) {
  const host = useContext(HostContext);
  const t = useT();
  const [helpful, setHelpful] = useState<boolean | null>(null);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'asking' | 'sending' | 'sent' | 'failed'>('asking');
  const editHref = host.editLink?.({ operationId: op.operationId, method: op.method, path: op.path, tag: op.tags[0] });
  if (!host.sendFeedback && !editHref) return null;

  const submit = async (answer: boolean, text: string) => {
    setState('sending');
    try {
      await host.sendFeedback!({ operationId: op.operationId, method: op.method, path: op.path, helpful: answer, comment: text.trim() });
      setState('sent');
    } catch {
      setState('failed');
    }
  };

  return (
    <div className="endpoint-footer">
      {host.sendFeedback && (
        <div className="feedback" data-testid={`feedback-${op.id}`}>
          {state === 'sent' ? (
            <span role="status">{t('Thanks for the feedback.')}</span>
          ) : helpful === null ? (
            <>
              <span id={`feedback-q-${op.id}`}>{t('Was this helpful?')}</span>
              <span role="group" aria-labelledby={`feedback-q-${op.id}`} className="feedback-answers">
                <button type="button" className="btn btn-outline btn-sm" data-answer="yes" onClick={() => setHelpful(true)}>
                  {t('Yes')}
                </button>
                <button type="button" className="btn btn-outline btn-sm" data-answer="no" onClick={() => setHelpful(false)}>
                  {t('No')}
                </button>
              </span>
            </>
          ) : (
            <form
              className="feedback-form"
              onSubmit={(e) => {
                e.preventDefault();
                void submit(helpful, comment);
              }}
            >
              <label htmlFor={`feedback-${op.id}`}>{helpful ? t('Glad to hear it. Anything to add?') : t('Sorry about that. What was missing or wrong?')}</label>
              <textarea id={`feedback-${op.id}`} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
              <span className="feedback-actions">
                {state === 'failed' && <span className="form-error">{t('It could not be sent. Try again?')}</span>}
                <button type="submit" className="btn btn-primary btn-sm" disabled={state === 'sending'}>
                  {t('Send feedback')}
                </button>
              </span>
            </form>
          )}
        </div>
      )}
      {editHref && (
        <a className="edit-link" href={editHref} target="_blank" rel="noopener noreferrer">
          {t('Edit this endpoint')}
        </a>
      )}
    </div>
  );
}

type Live =
  | { kind: 'idle' }
  | { kind: 'loading'; partial?: LiveResponse }
  | { kind: 'done'; res: LiveResponse; fromHistory?: number; request?: BuiltRequest }
  | { kind: 'error'; message: string };

interface Props {
  op: Operation;
  serverUrl: string;
  schemes: SecurityScheme[];
  auth: AuthValues;
  onAuthorize: () => void;
  tryIt: boolean;
  /** The credentials to use right now; renews an expired OAuth token first. */
  freshAuth: () => Promise<AuthValues>;
  /** Signs or adjusts a request just before it is sent (AWS Signature V4, the `onRequest` hook). */
  prepare: (request: BuiltRequest, op: Operation, serverUrl?: string) => Promise<BuiltRequest>;
  /** Set when the mock environment is selected: answers a request without the network. */
  mockSend: ((request: BuiltRequest) => Promise<LiveResponse>) | null;
  /** Which set of saved variables applies: one per spec and environment. */
  varScope: string;
  /** When and why sending needs a confirmation; see `confirmRequests`. */
  guard: RequestGuard;
  /** Storage namespace for this spec; `null` turns remembering off. */
  storageKey: string | null;
  /** Called after each request that got a response, to record it in the history. */
  onSent: (entry: HistoryEntry) => void;
  /**
   * A history entry or saved request to load into this console. A new object
   * each time one is picked; a `status` of 0 means there is no response to show.
   */
  restore: HistoryEntry | null;
  /** Called to add the console's current inputs to the collection under a name. */
  onSaveRequest: (opId: string, name: string, values: SavedValues, extras: { checks?: Check[]; captures?: CaptureRule[] }) => void;
}

export interface RequestGuard {
  /** Lower-case methods that always ask. */
  methods: ReadonlySet<string>;
  /** Set when the current server is a guarded one: its name, for the prompt. */
  guardedServer: string | null;
}

const READ_ONLY = new Set(['get', 'head', 'options']);

/** Saved inputs, laid over the spec's defaults so new parameters still get theirs. */
function startingValues(op: Operation, saved: SavedValues | null): TryValues {
  const fresh = initialValues(op);
  if (!saved) return fresh;
  const contentType = op.requestBody?.content.some((m) => m.contentType === saved.contentType)
    ? saved.contentType
    : fresh.contentType;
  const body = contentType === fresh.contentType ? fresh : { ...fresh, ...bodyValues(op, contentType) };
  const known = (stored: Record<string, string> | undefined, defaults: Record<string, string>) =>
    Object.fromEntries(Object.keys(defaults).map((k) => [k, stored?.[k] ?? defaults[k]]));
  return {
    ...body,
    params: known(saved.params, fresh.params),
    form: known(saved.form, body.form),
    body: typeof saved.body === 'string' && contentType === saved.contentType ? saved.body : body.body,
  };
}

export const OperationView = memo(function OperationView({ op, serverUrl, schemes, auth, onAuthorize, tryIt, guard, freshAuth, prepare, mockSend, varScope, storageKey, onSent, restore, onSaveRequest }: Props) {
  const t = useT();
  const host = useContext(HostContext);
  const [values, setValues] = useState<TryValues>(() =>
    restore ? startingValues(op, restore.values) : startingValues(op, storageKey ? loadValues(storageKey, op.id) : null),
  );
  const [consoleOpen, setConsoleOpen] = useState(Boolean(restore));
  const lang = useLanguage();
  const [live, setLive] = useState<Live>(() =>
    restore?.status ? { kind: 'done', res: responseFromHistory(restore), fromHistory: restore.time } : { kind: 'idle' },
  );
  const [problem, setProblem] = useState<string | null>(null);

  // Load a history entry picked while this section is already on screen.
  const applied = useRef(restore);
  useEffect(() => {
    if (!restore || applied.current === restore) return;
    applied.current = restore;
    setValues(startingValues(op, restore.values));
    setLive(restore.status ? { kind: 'done', res: responseFromHistory(restore), fromHistory: restore.time } : { kind: 'idle' });
    setProblem(null);
    setConsoleOpen(true);
  }, [restore, op]);

  // Remember what was typed, shortly after the last keystroke.
  const touched = useRef(false);
  useEffect(() => {
    if (!storageKey || !touched.current) return;
    const timer = window.setTimeout(() => saveValues(storageKey, op.id, toSaved(values)), 400);
    return () => window.clearTimeout(timer);
  }, [values, storageKey, op.id]);
  const change: typeof setValues = (next) => {
    touched.current = true;
    setValues(next);
  };

  const successStatus = op.responses.find((r) => r.status.startsWith('2'))?.status ?? op.responses[0]?.status;
  const [openStatus, setOpenStatus] = useState<string | undefined>(successStatus);

  const examples = useMemo(
    () =>
      op.responses
        .map((r) => {
          const media = r.content.find((m) => /json/i.test(m.contentType)) ?? r.content[0];
          if (!media) return null;
          const variants = media.examples.length
            ? media.examples.map((e) => ({ name: e.name, label: e.summary || e.name, ...toCode(e.value) }))
            : [{ name: '', label: '', ...toCode(media.example ?? exampleFromSchema(media.schema, 'response')) }];
          return { status: r.status, variants };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
    [op],
  );
  const [exampleStatus, setExampleStatus] = useState(examples[0]?.status);
  const [exampleName, setExampleName] = useState('');
  const example = examples.find((e) => e.status === exampleStatus) ?? examples[0];
  const variant = example?.variants.find((v) => v.name === exampleName) ?? example?.variants[0];

  const isWebhook = op.kind === 'webhook';
  const payload = useMemo(() => {
    if (!isWebhook) return null;
    const media = op.requestBody?.content[0];
    if (!media) return null;
    return media.examples.length
      ? media.examples.map((e) => ({ name: e.name, label: e.summary || e.name, ...toCode(e.value) }))
      : [{ name: '', label: '', ...toCode(media.example ?? exampleFromSchema(media.schema, 'request')) }];
  }, [op, isWebhook]);
  const [payloadName, setPayloadName] = useState('');
  const payloadVariant = payload?.find((v) => v.name === payloadName) ?? payload?.[0];

  // `{{variables}}` saved from earlier responses are filled in before a request is built.
  const vars = useVariables(varScope);
  const filled = useMemo(() => applyVariables(values, auth, vars), [values, auth, vars]);
  const preview = useMemo(
    () => buildRequest(op, serverUrl, filled.values, schemes, filled.auth, true),
    [op, serverUrl, filled, schemes],
  );
  const [captureRules, setCaptureRules] = useState<CaptureRule[]>(() => (storageKey ? loadCaptureRules(storageKey, op.id) : []));
  const updateRules = (next: CaptureRule[]) => {
    setCaptureRules(next);
    if (storageKey) saveCaptureRules(storageKey, op.id, next);
  };
  const snippet = useMemo(() => renderSnippet(lang, preview), [lang, preview]);
  // A sample written in the spec is shown first when there is one; choosing a generated language leaves it.
  const [sampleIndex, setSampleIndex] = useState<number | null>(op.codeSamples.length ? 0 : null);

  const needsAuth = op.security.length > 0;
  const hasCredentials = op.security.some((keys) => keys.every((k) => auth[k]?.trim()));
  const body = op.requestBody;
  const bodyMedia = body?.content.find((m) => m.contentType === values.contentType) ?? body?.content[0];

  const mode = bodyMode(op, values.contentType);
  // A response loaded from history may have a truncated body, so it is not checked.
  const validation = useMemo(
    () => (live.kind === 'done' && !live.fromHistory ? validateResponse(op, live.res) : null),
    [live, op],
  );

  // Binary responses are held as object URLs; release them when replaced or unmounted.
  const blobUrl = live.kind === 'done' ? live.res.blobUrl : undefined;
  useEffect(() => () => void (blobUrl && URL.revokeObjectURL(blobUrl)), [blobUrl]);

  const setParam = (key: string, value: string) =>
    change((v) => ({ ...v, params: { ...v.params, [key]: value } }));

  const send = async () => {
    const missing = missingRequired(op, values);
    if (missing.length) {
      setProblem(t('Fill in the required fields: {names}.', { names: missing.join(', ') }));
      return;
    }
    setProblem(null);
    // Renew an expired OAuth token first, then let the request be signed or adjusted.
    let request: BuiltRequest;
    try {
      const current = applyVariables(values, await freshAuth(), vars);
      request = await prepare(buildRequest(op, serverUrl, current.values, schemes, current.auth, false), op, serverUrl);
    } catch (err) {
      setLive({ kind: 'error', message: (err as Error).message });
      return;
    }
    const verb = op.method.toUpperCase();
    const onGuardedServer = guard.guardedServer !== null && !READ_ONLY.has(op.method);
    if (guard.methods.has(op.method) || onGuardedServer) {
      const confirmed = await confirmAction({
        title: onGuardedServer ? t('Send this {verb} to {server}?', { verb, server: guard.guardedServer! }) : t('Send this {verb} request?', { verb }),
        message:
          op.method === 'delete'
            ? t('It is sent to the real server and may permanently delete data there.')
            : t('It is sent to the real server and may change data there.'),
        subject: `${verb} ${request.url}`,
        confirmLabel: t('Send {verb}', { verb }),
        tone: 'danger',
        // Remembered per method, and separately for each guarded server.
        rememberAs: onGuardedServer ? `send-${op.method}@${guard.guardedServer}` : `send-${op.method}`,
      });
      if (!confirmed) return;
    }
    setLive({ kind: 'loading' });
    try {
      // The in-browser mock answers from the spec; everything else goes to the network.
      abort.current = new AbortController();
      const res = mockSend
        ? await mockSend(request)
        : await sendRequest(request, { signal: abort.current.signal, onStream: (partial) => setLive({ kind: 'loading', partial }) });
      setLive({ kind: 'done', res, request });
      host.emit('request', { operationId: op.operationId ?? op.id, method: op.method, path: op.path, status: res.status, ms: res.ms, mock: Boolean(mockSend) });
      // Refresh the variables this endpoint is set to keep updated.
      if (captureRules.length && res.kind === 'text') {
        try {
          const json = JSON.parse(res.body);
          for (const rule of captureRules) {
            const value = readPath(json, rule.path);
            if (value !== undefined && value !== null && typeof value !== 'object') setVariable(varScope, rule.name, String(value));
          }
        } catch {
          /* not JSON this time: leave the variables as they are */
        }
      }
      if (storageKey) {
        saveValues(storageKey, op.id, toSaved(values));
        onSent(historyEntry(op, request.url, values, res));
      }
    } catch (err) {
      setLive({ kind: 'error', message: (err as Error).message });
    }
  };

  const abort = useRef<AbortController | null>(null);
  // Leaving the page (or switching spec) must not leave a stream running.
  useEffect(() => () => abort.current?.abort(), []);

  const reset = async () => {
    // Only worth asking when there is typed work to lose.
    if (touched.current || (storageKey && loadValues(storageKey, op.id))) {
      const confirmed = await confirmAction({
        title: t('Reset this request?'),
        message: t('What you entered for this endpoint is replaced by the examples from the spec.'),
        confirmLabel: t('Reset'),
      });
      if (!confirmed) return;
    }
    setValues(initialValues(op));
    setLive({ kind: 'idle' });
    setProblem(null);
    touched.current = false;
    if (storageKey) saveValues(storageKey, op.id, null);
  };

  return (
    <section className="op" id={`op-${op.id}`} data-section={`op-${op.id}`}>
      <div className="op-docs">
        <div className="op-endpoint">
          <span className={`method pill m-${op.method}`}>{op.verb ?? op.method}</span>
          <code className="op-path">
            <PathText path={op.path} />
          </code>
        </div>
        <h3 className={`op-title ${op.deprecated ? 'is-deprecated' : ''}`}>
          <a href={`#op-${op.id}`}>{op.summary || op.operationId || op.path}</a>
          <CopyLinkButton sectionId={`op-${op.id}`} what="this endpoint" />
        </h3>
        <div className="op-meta">
          {op.deprecated && <span className="badge badge-warn">{t('Deprecated')}</span>}
          {isWebhook ? (
            <span className="badge badge-accent">{op.verb === 'pub' ? 'You publish this message' : op.verb === 'sub' ? 'You receive this message' : op.verb === 'subscription' ? 'Subscription · delivered over a socket' : 'Webhook · sent to your server'}</span>
          ) : needsAuth ? (
            <span className="badge">
              <LockIcon />
              {op.security.map((keys) => keys.join(' + ')).join(' or ')}
            </span>
          ) : (
            <span className="badge">{t('Public')}</span>
          )}
        </div>
        <Markdown source={op.description} className="op-desc" headingLevel={4} />

        {PARAM_GROUPS.map((group) => {
          const params = op.parameters.filter((p) => p.in === group.in);
          if (!params.length) return null;
          return (
            <div className="block" key={group.in}>
              <h4 className="block-title">{t(group.title)}</h4>
              <div className="fields">
                {params.map((p) => (
                  <Field
                    key={p.name}
                    name={p.name}
                    required={p.required}
                    depth={0}
                    schema={{
                      ...(p.schema ?? {}),
                      description: p.description ?? p.schema?.description,
                      deprecated: p.deprecated ?? p.schema?.deprecated,
                    }}
                  />
                ))}
              </div>
            </div>
          );
        })}

        {body && bodyMedia && (
          <div className="block">
            <h4 className="block-title">
              {isWebhook ? t('Payload') : t('Request body')}
              {body.required && <span className="flag flag-required">{t('required')}</span>}
              <span className="block-aside">{bodyMedia.contentType}</span>
            </h4>
            <Markdown source={body.description} className="field-desc" />
            <SchemaView schema={bodyMedia.schema} />
          </div>
        )}

        {op.responses.length > 0 && (
          <div className="block">
            <h4 className="block-title">{isWebhook ? t('Respond with') : t('Responses')}</h4>
            <div className="responses">
              {op.responses.map((r) => {
                const media = r.content[0];
                const open = openStatus === r.status;
                return (
                  <div className={`response ${open ? 'is-open' : ''}`} key={r.status}>
                    <button
                      type="button"
                      className="response-head"
                      aria-expanded={open}
                      disabled={!media?.schema}
                      onClick={() => setOpenStatus(open ? undefined : r.status)}
                    >
                      <span className={`status ${statusClass(r.status)}`}>{r.status}</span>
                      <span className="response-desc">{r.description}</span>
                      {media?.schema && (
                        <span className="response-chevron">
                          <ChevronIcon />
                        </span>
                      )}
                    </button>
                    {open && media?.schema && (
                      <div className="response-body">
                        <SchemaView schema={media.schema} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {(host.plugins ?? [])
          .filter((plugin) => plugin.operation)
          .map((plugin) => (
            <PluginSlot key={plugin.name} name={plugin.name} className="plugin-operation" quiet deps={[plugin, op]} fill={(element) => plugin.operation!(pluginOperation(op), element)} />
          ))}
        <EndpointFooter op={op} />

        {op.callbacks.length > 0 && (
          <div className="block">
            <h4 className="block-title">{t('Callbacks')}</h4>
            <p className="block-note">Requests this API sends to a URL you provide in the request.</p>
            <div className="responses">
              {op.callbacks.map((cb) => (
                <CallbackItem key={`${cb.name} ${cb.method} ${cb.expression}`} callback={cb} />
              ))}
            </div>
          </div>
        )}
      </div>

      <aside className="op-aside">
        {tryIt && isWebhook && (op.verb === 'pub' || op.verb === 'sub') && /^wss?:\/\//i.test(serverUrl) && <ChannelConsole op={op} serverUrl={serverUrl} />}
        {tryIt && !isWebhook && op.tryIt && (
        <div className={`console ${consoleOpen ? 'is-open' : ''}`}>
          <div className="console-bar">
            <span className={`method m-${op.method}`}>{op.verb ?? op.method}</span>
            <code className="console-url" title={preview.url}>
              <PathText path={op.path} />
            </code>
            <button
              type="button"
              className={consoleOpen ? 'btn btn-ghost btn-sm' : 'btn btn-primary btn-sm'}
              onClick={() => {
                if (!consoleOpen) host.emit('console-open', { operationId: op.operationId ?? op.id, method: op.method, path: op.path });
                setConsoleOpen((v) => !v);
              }}
              aria-expanded={consoleOpen}
              data-testid={`try-${op.id}`}
            >
              {consoleOpen ? (
                t('Close')
              ) : (
                <>
                  <PlayIcon /> {t('Try it')}
                </>
              )}
            </button>
          </div>

          {consoleOpen && (
            <form
              className="console-form"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              {needsAuth && !hasCredentials && (
                <div className="notice">
                  <LockIcon />
                  <span>{t('This endpoint needs credentials.')}</span>
                  <button type="button" className="link" onClick={onAuthorize}>
                    {t('Authorize')}
                  </button>
                </div>
              )}

              {op.parameters
                .map((p) => {
                  const key = paramKey(p);
                  const id = `${op.id}-${key}`;
                  const options: unknown[] | undefined =
                    p.schema?.enum ?? (p.schema?.type === 'boolean' ? [true, false] : undefined);
                  return (
                    <div className="input-row" key={key}>
                      <label htmlFor={id}>
                        <code>{p.name}</code>
                        {p.required && <span className="req" title="Required">*</span>}
                        <span className="input-in">{p.in}</span>
                      </label>
                      {options ? (
                        <Select
                          id={id}
                          value={values.params[key] ?? ''}
                          onChange={(value) => setParam(key, value)}
                          placeholder={p.required ? 'Select…' : 'Any'}
                          options={[
                            ...(p.required ? [] : [{ value: '', label: 'Any' }]),
                            ...options.map((o) => ({ value: String(o), label: String(o) })),
                          ]}
                        />
                      ) : isDateFormat(p.schema) ? (
                        <DatePicker
                          id={id}
                          name={p.name}
                          withTime={p.schema?.format === 'date-time'}
                          value={values.params[key] ?? ''}
                          onChange={(value) => setParam(key, value)}
                        />
                      ) : (
                        <input
                          id={id}
                          type="text"
                          spellCheck={false}
                          autoComplete="off"
                          placeholder={p.schema?.default !== undefined ? `${p.schema.default} (default)` : (p.schema?.type ?? 'value')}
                          value={values.params[key] ?? ''}
                          onChange={(e) => setParam(key, e.target.value)}
                        />
                      )}
                    </div>
                  );
                })}

              {body && (
                <div className="input-body">
                  <div className="input-body-head">
                    <label htmlFor={mode === 'form' ? undefined : `${op.id}-body`}>{t('Body')}</label>
                    {mode === 'text' && bodyMedia && bodyMedia.examples.length > 1 && (
                      <Select
                        label="Load an example"
                        className="example-select"
                        size="sm"
                        value=""
                        placeholder="Load an example…"
                        options={bodyMedia.examples.map((x) => ({ value: x.name, label: x.summary || x.name }))}
                        onChange={(name) => {
                          const picked = bodyMedia.examples.find((x) => x.name === name);
                          if (picked) change((v) => ({ ...v, body: toCode(picked.value).code }));
                        }}
                      />
                    )}
                    {body.content.length > 1 ? (
                      <Select
                        label="Content type"
                        className="content-type-select"
                        size="sm"
                        value={values.contentType ?? ''}
                        options={body.content.map((m) => ({ value: m.contentType, label: m.contentType }))}
                        onChange={(type) => change((v) => ({ ...v, ...bodyValues(op, type) }))}
                      />
                    ) : (
                      <span className="input-in">{values.contentType}</span>
                    )}
                  </div>
                  {mode === 'form' ? (
                    <div className="form-fields">
                      {(formFieldsOf(bodyMedia) ?? []).map((field) => {
                        const fieldId = `${op.id}-form-${field.name}`;
                        const options: unknown[] | undefined =
                          field.schema.enum ?? (field.schema.type === 'boolean' ? [true, false] : undefined);
                        return (
                          <div className="input-row" key={field.name}>
                            <label htmlFor={fieldId}>
                              <code>{field.name}</code>
                              {field.required && <span className="req" title="Required">*</span>}
                              {field.isFile && <span className="input-in">file</span>}
                            </label>
                            {field.isFile ? (
                              <FilePicker
                                id={fieldId}
                                name={field.name}
                                multiple={field.multiple}
                                files={values.files[field.name] ?? []}
                                onChange={(files) => change((v) => ({ ...v, files: { ...v.files, [field.name]: files } }))}
                              />
                            ) : options ? (
                              <Select
                                id={fieldId}
                                value={values.form[field.name] ?? ''}
                                placeholder={field.required ? 'Select…' : 'None'}
                                options={[
                                  ...(field.required ? [] : [{ value: '', label: 'None' }]),
                                  ...options.map((o) => ({ value: String(o), label: String(o) })),
                                ]}
                                onChange={(value) => change((v) => ({ ...v, form: { ...v.form, [field.name]: value } }))}
                              />
                            ) : isDateFormat(field.schema) ? (
                              <DatePicker
                                id={fieldId}
                                name={field.name}
                                withTime={field.schema.format === 'date-time'}
                                value={values.form[field.name] ?? ''}
                                onChange={(value) => change((v) => ({ ...v, form: { ...v.form, [field.name]: value } }))}
                              />
                            ) : (
                              <input
                                id={fieldId}
                                type="text"
                                spellCheck={false}
                                autoComplete="off"
                                placeholder={field.schema.type ?? 'value'}
                                value={values.form[field.name] ?? ''}
                                onChange={(e) => change((v) => ({ ...v, form: { ...v.form, [field.name]: e.target.value } }))}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : mode === 'file' ? (
                    <FilePicker
                      id={`${op.id}-body`}
                      name="the request body"
                      files={values.bodyFile ? [values.bodyFile] : []}
                      onChange={(files) => change((v) => ({ ...v, bodyFile: files[0] ?? null }))}
                    />
                  ) : /json/i.test(values.contentType ?? '') ? (
                    <JsonEditor
                      id={`${op.id}-body`}
                      value={values.body}
                      schema={bodyMedia?.schema}
                      onChange={(text) => change((v) => ({ ...v, body: text }))}
                    />
                  ) : (
                    <textarea
                      id={`${op.id}-body`}
                      spellCheck={false}
                      rows={Math.min(14, Math.max(4, values.body.split('\n').length))}
                      value={values.body}
                      onChange={(e) => change((v) => ({ ...v, body: e.target.value }))}
                    />
                  )}
                </div>
              )}

              {Object.keys(vars).length > 0 && (
                <p className="vars-hint">
                  {t('Saved variables:')}{' '}
                  {Object.keys(vars).map((name) => (
                    <code key={name} className="chip" title={vars[name]}>{`{{${name}}}`}</code>
                  ))}
                </p>
              )}

              {problem && (
                <p className="form-error" role="alert">
                  {problem}
                </p>
              )}

              <div className="console-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reset()}>
                  {t('Reset')}
                </button>
                {storageKey && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    data-testid={`save-${op.id}`}
                    onClick={async () => {
                      const name = await promptAction({
                        title: t('Save this request'),
                        message: t('It is added to your saved requests for this API, with everything entered here except files and credentials.'),
                        input: { label: t('Name'), initial: op.summary ?? `${op.method.toUpperCase()} ${op.path}` },
                        confirmLabel: t('Save request'),
                      });
                      // A response that is on screen becomes the request's checks; its capture rules go along.
                      const checks = live.kind === 'done' && !live.fromHistory ? checksFrom(live.res) : undefined;
                      if (name) onSaveRequest(op.id, name, toSaved(values), { checks, captures: captureRules });
                    }}
                  >
                    {t('Save…')}
                  </button>
                )}
                {live.kind === 'loading' && live.partial ? (
                  // Its own key, so React never turns this very element into the submit button
                  // while the click that stopped the stream is still being handled.
                  <button
                    key="stop"
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={(e) => {
                      e.preventDefault();
                      abort.current?.abort();
                    }}
                    data-testid={`stop-${op.id}`}
                  >
                    {t('Stop')}
                  </button>
                ) : (
                  <button
                    key="send"
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={live.kind === 'loading'}
                    data-testid={`send-${op.id}`}
                  >
                    {live.kind === 'loading' ? t('Sending…') : t('Send request')}
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
        )}

        {isWebhook ? (
          payloadVariant && (
            <CodeCard
              header={
                <>
                  <span className="code-title">{t('Example payload')}</span>
                  {payload && payload.length > 1 && (
                    <Select
                      className="code-select"
                      variant="code"
                      size="sm"
                      label="Example"
                      value={payloadVariant.name}
                      options={payload.map((v) => ({ value: v.name, label: v.label }))}
                      onChange={setPayloadName}
                    />
                  )}
                </>
              }
              code={payloadVariant.code}
              json={payloadVariant.json}
            />
          )
        ) : (
          <CodeCard
            header={
              <Tabs
                // Samples written in the spec (usually SDK calls) come first, then the generated ones.
                items={[...op.codeSamples.map((sample, i) => ({ id: `sample-${i}`, label: sample.label })), ...LANGS.map((l) => ({ id: l.id as string, label: l.label }))]}
                value={sampleIndex !== null ? `sample-${sampleIndex}` : lang}
                onChange={(id) => {
                  if (id.startsWith('sample-')) return setSampleIndex(Number(id.slice(7)));
                  setSampleIndex(null);
                  setLanguage(id as Lang);
                }}
                label="Language"
              />
            }
            code={sampleIndex !== null ? op.codeSamples[sampleIndex].source : snippet}
          />
        )}

        {live.kind === 'error' && (
          <div className="live-error" role="alert">
            <strong>{t('Request failed')}</strong>
            <p>{live.message}</p>
          </div>
        )}

        {live.kind === 'loading' && live.partial && (
          <CodeCard
            header={
              <div className="live-head" data-testid={`stream-${op.id}`}>
                <span className={`status ${statusClass(live.partial.status)}`}>
                  {live.partial.status} {live.partial.statusText}
                </span>
                <span className="live-meta live-streaming">
                  {t('Streaming…')} {formatSize(live.partial.size)}
                </span>
              </div>
            }
            code={live.partial.body}
            empty={t('Waiting for the first event…')}
          />
        )}

        {live.kind === 'loading' && live.partial ? null : live.kind === 'done' ? (
          (() => {
            const { text, json } = prettyBody(live.res);
            // A plugin may show this response its own way; the first one that claims it does.
            const shown: PluginResponse = { status: live.res.status, contentType: live.res.contentType, body: live.res.kind === 'text' ? live.res.body : '', blobUrl: live.res.blobUrl, headers: live.res.headers, operation: pluginOperation(op) };
            const viewer = (host.plugins ?? []).find((plugin) => {
              try {
                return plugin.response?.match(shown);
              } catch {
                return false;
              }
            });
            return (
              <CodeCard
                header={
                  <div className="live-head" data-testid={`live-${op.id}`} role="status">
                    <span className={`status ${statusClass(live.res.status)}`}>
                      {live.res.status} {live.res.statusText}
                    </span>
                    <span className="live-meta">
                      {live.fromHistory ? `${timeAgo(live.fromHistory)} · ` : ''}
                      {live.res.ms} ms · {formatSize(live.res.size)}
                    </span>
                  </div>
                }
                code={text}
                json={json}
                notice={validation && <ValidationNotice validation={validation} />}
                empty="The response has no body."
                body={
                  viewer ? (
                    <PluginSlot name={viewer.name} className="plugin-response" deps={[viewer, live.res]} fill={(element) => viewer.response!.render(shown, element)} />
                  ) : live.res.kind === 'text' ? undefined : (
                    <div className="live-binary">
                      {live.res.kind === 'image' ? (
                        <img src={live.res.blobUrl} alt="Response body" />
                      ) : (
                        <p>
                          Binary response ({live.res.contentType.split(';')[0]}, {formatSize(live.res.size)}).
                        </p>
                      )}
                      <a className="live-download" href={live.res.blobUrl} download={live.res.filename ?? 'response'}>
                        Download{live.res.filename ? ` ${live.res.filename}` : ''}
                      </a>
                    </div>
                  )
                }
                footer={
                  live.fromHistory ? undefined : (
                  <>
                  {json && (
                    <CaptureForm
                      opId={op.id}
                      json={JSON.parse(live.res.body)}
                      rules={captureRules}
                      onSave={(rule, value, keep) => {
                        setVariable(varScope, rule.name, value);
                        const others = captureRules.filter((r) => r.name !== rule.name);
                        updateRules(keep ? [...others, rule] : others);
                      }}
                      onForget={(rule) => updateRules(captureRules.filter((r) => r !== rule))}
                    />
                  )}
                  {live.request && (
                    <div className="live-actions">
                      {/* The request exactly as it was sent, credentials included. */}
                      <CopyTextButton text={renderSnippet('curl', live.request)} label={t('Copy as cURL')} testId={`copy-curl-${op.id}`} />
                    </div>
                  )}
                  <details className="live-headers">
                    <summary>Response headers ({live.res.headers.length})</summary>
                    <dl>
                      {live.res.headers.map(([k, v]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                  </>
                  )
                }
              />
            );
          })()
        ) : example && variant ? (
          <CodeCard
            header={
              <>
                <span className="code-title">{t('Example response')}</span>
                {example.variants.length > 1 && (
                  <Select
                    className="code-select"
                    variant="code"
                    size="sm"
                    label="Example"
                    value={variant.name}
                    options={example.variants.map((v) => ({ value: v.name, label: v.label }))}
                    onChange={setExampleName}
                  />
                )}
                <Tabs
                  items={examples.map((e) => ({
                    id: e.status,
                    label: <span className={`status-text ${statusClass(e.status)}`}>{e.status}</span>,
                  }))}
                  value={example.status}
                  onChange={setExampleStatus}
                  label="Response status"
                />
              </>
            }
            code={variant.code}
            json={variant.json}
          />
        ) : null}
      </aside>
    </section>
  );
});
