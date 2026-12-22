import { forgetKey, forgetTokens, importSigningKey, keyFor, rememberKey, type SigningKey } from '../lib/keypair';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { onTabListKeyDown, useModalFocus } from '../lib/a11y';
import { translate, useT } from '../lib/i18n';
import { discoverOpenId, FLOW_LABELS, redirectUri, runOAuthFlow, type DevicePrompt, type OAuthFlow, type OAuthGrant } from '../lib/oauth';
import type { SavedRequest } from '../lib/collection';
import type { LintReport } from '../lib/lint';
import type { RunReport, StepResult } from '../lib/runner';
import { serverUrl, type Operation, type SecurityScheme, type Server } from '../lib/openapi';
import type { KaggerOptions } from '../lib/options';
import type { AuthValues } from '../lib/request';
import { isVariableName, setVariables, useVariables } from '../lib/variables';
import type { CustomEnvironment, HistoryEntry } from '../lib/storage';
import { statusClass, timeAgo } from './OperationView';
import { confirmAction } from './Confirm';
import { FilePicker, Select } from './Controls';
import { CloseIcon } from './Icons';

export type SpecSource = { kind: 'url'; url: string } | { kind: 'text'; text: string; name: string } | { kind: 'graphql'; url: string };

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useModalFocus(ref);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={ref}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('Close')}>
            <CloseIcon />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function describeScheme(s: SecurityScheme): { label: string; hint: string; placeholder: string } {
  if (s.keyPair) {
    return s.keyPair.kind === 'signature'
      ? { label: 'Signed requests (key pair)', hint: 'Every request is signed with your private key (HTTP Message Signatures, RFC 9421). No token is sent.', placeholder: 'Client id (the key id)' }
      : { label: 'Key-bound token (DPoP)', hint: 'A short-lived token is asked for with your private key and sent with a proof made for each request.', placeholder: 'Client id' };
  }
  if (s.aws) {
    return { label: 'AWS Signature V4', hint: 'Each request is signed with these keys just before it is sent.', placeholder: 'accessKeyId:secretAccessKey[:sessionToken]' };
  }
  if (s.type === 'apiKey') {
    if (s.in === 'cookie') {
      return { label: 'API key (cookie)', hint: `Sent as the ${s.name} cookie. A browser only lets a page set cookies for its own site: for an API on another site, the cookie your browser already holds for it is sent instead.`, placeholder: 'Your API key' };
    }
    return { label: 'API key', hint: `Sent as the ${s.name} ${s.in === 'query' ? 'query parameter' : s.in ?? 'header'}.`, placeholder: 'Your API key' };
  }
  if (s.type === 'http' && s.scheme === 'basic') {
    return { label: 'Basic auth', hint: 'Sent as a Basic Authorization header.', placeholder: 'username:password' };
  }
  if (s.type === 'http' && s.scheme === 'digest') {
    return { label: 'Digest auth', hint: 'Answers the server\'s challenge; the password itself is never sent. A server on another site must expose the WWW-Authenticate header.', placeholder: 'username:password' };
  }
  const kind = s.type === 'oauth2' ? 'OAuth 2 access token' : s.type === 'openIdConnect' ? 'OpenID Connect token' : 'Bearer token';
  return { label: kind, hint: 'Sent as a Bearer Authorization header.', placeholder: 'Token' };
}

/** The "sign in" part of an OAuth 2 scheme: runs a flow and hands back the token. */
function OAuthSignIn({
  scheme,
  defaults,
  onToken,
  onGrant,
}: {
  scheme: SecurityScheme;
  defaults: KaggerOptions['oauth'];
  onToken: (token: string) => void;
  /** Called with what is needed to renew the token later. */
  onGrant: (grant: OAuthGrant) => void;
}) {
  const storageKey = `kagger.oauth.${scheme.key}.clientId`;
  // OAuth 2 schemes list their flows in the spec; OpenID Connect ones are discovered on demand.
  const [flows, setFlows] = useState<OAuthFlow[]>(scheme.flows);
  const [discovery, setDiscovery] = useState<{ state: 'idle' | 'loading' | 'failed'; message?: string }>({ state: 'idle' });
  const [kind, setKind] = useState<OAuthFlow['kind'] | undefined>(scheme.flows[0]?.kind);
  const flow: OAuthFlow | undefined = flows.find((f) => f.kind === kind) ?? flows[0];
  const [clientId, setClientId] = useState(() => {
    try {
      return localStorage.getItem(storageKey) ?? defaults?.clientId ?? '';
    } catch {
      return defaults?.clientId ?? '';
    }
  });
  const [clientSecret, setClientSecret] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [scopes, setScopes] = useState<Set<string>>(
    () => new Set(defaults?.scopes ?? scheme.flows.flatMap((f) => f.scopes.map((s) => s.name))),
  );
  const [status, setStatus] = useState<{ kind: 'idle' | 'busy' | 'done' | 'error'; text?: string }>({ kind: 'idle' });
  // The sign-in form is tucked away until asked for, so the dialog stays short.
  const [expanded, setExpanded] = useState(false);

  const interactive = flow?.kind === 'authorizationCode' || flow?.kind === 'implicit';

  const open = async () => {
    setExpanded(true);
    if (flows.length || !scheme.openIdConnectUrl) return;
    setDiscovery({ state: 'loading' });
    try {
      const found = await discoverOpenId(scheme.openIdConnectUrl);
      setFlows(found);
      setKind(found[0].kind);
      // Nothing was ticked yet, because the scopes were not known until now. A provider lists
      // every scope it knows (Keycloak includes `offline_access`), so only the sign-in ones are
      // ticked; the rest are a click away.
      if (!defaults?.scopes) {
        const offered = found.flatMap((f) => f.scopes.map((s) => s.name));
        const basic = offered.filter((name) => ['openid', 'profile', 'email'].includes(name));
        setScopes(new Set(basic.length ? basic : offered));
      }
      setDiscovery({ state: 'idle' });
    } catch (err) {
      setDiscovery({ state: 'failed', message: (err as Error).message });
    }
  };
  const id = (part: string) => `oauth-${scheme.key}-${part}`;

  const start = async () => {
    if (!flow) return;
    setStatus({ kind: 'busy' });
    try {
      const token = await runOAuthFlow(flow, {
        clientId: clientId.trim(),
        clientSecret,
        username,
        password,
        scopes: flow.scopes.map((s) => s.name).filter((s) => scopes.has(s)),
        onDevicePrompt: setDevice,
        signal: (cancel.current = new AbortController()).signal,
      });
      setDevice(null);
      // Kept so the token can be renewed in the background when it expires.
      onGrant({ refreshToken: token.refreshToken, tokenUrl: flow.tokenUrl, clientId: clientId.trim(), clientSecret, expiresAt: token.expiresIn ? Date.now() + token.expiresIn * 1000 : undefined });
      try {
        localStorage.setItem(storageKey, clientId.trim());
      } catch {
        /* storage unavailable */
      }
      onToken(token.accessToken);
      const minutes = token.expiresIn ? Math.max(1, Math.round(token.expiresIn / 60)) : null;
      setStatus({ kind: 'done', text: `Token received${minutes ? `, valid for about ${minutes} min` : ''}.` });
    } catch (err) {
      setDevice(null);
      setStatus({ kind: 'error', text: (err as Error).message });
    }
  };
  const [device, setDevice] = useState<DevicePrompt | null>(null);
  const cancel = useRef<AbortController | null>(null);
  // Closing the dialog stops a device flow that is still polling.
  useEffect(() => () => cancel.current?.abort(), []);

  if (!expanded) {
    return (
      <button type="button" className="btn btn-outline btn-sm oauth-open" onClick={() => void open()} data-testid={`oauth-open-${scheme.key}`}>
        {translate('Sign in to get a token…')}
      </button>
    );
  }
  if (!flow) {
    return (
      <div className="oauth">
        {discovery.state === 'failed' ? (
          <p className="oauth-status is-error" role="alert">
            {discovery.message} You can still paste a token above.
          </p>
        ) : (
          <p className="oauth-status" role="status">
            Reading the provider's configuration…
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="oauth">
      <div className="oauth-head">
        <span>Sign in to get a token</span>
        {flows.length > 1 && (
          <Select
            label="OAuth flow"
            size="sm"
            testId={`oauth-flow-${scheme.key}`}
            value={flow.kind}
            options={flows.map((f) => ({ value: f.kind, label: FLOW_LABELS[f.kind] }))}
            onChange={(next) => setKind(next as OAuthFlow['kind'])}
          />
        )}
      </div>

      <div className="oauth-grid">
        <label htmlFor={id('client')}>Client ID</label>
        <input id={id('client')} type="text" autoComplete="off" spellCheck={false} value={clientId} onChange={(e) => setClientId(e.target.value)} />
        {flow.kind !== 'implicit' && (
          <>
            <label htmlFor={id('secret')}>Client secret</label>
            <input
              id={id('secret')}
              type="password"
              autoComplete="off"
              placeholder={flow.kind === 'clientCredentials' ? '' : 'Optional'}
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
            />
          </>
        )}
        {flow.kind === 'password' && (
          <>
            <label htmlFor={id('user')}>Username</label>
            <input id={id('user')} type="text" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} />
            <label htmlFor={id('pass')}>Password</label>
            <input id={id('pass')} type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
          </>
        )}
      </div>

      {flow.scopes.length > 0 && (
        <fieldset className="oauth-scopes">
          <legend>{translate('Scopes')}</legend>
          {flow.scopes.map((s) => (
            <label key={s.name}>
              <input
                type="checkbox"
                checked={scopes.has(s.name)}
                onChange={(e) =>
                  setScopes((prev) => {
                    const next = new Set(prev);
                    if (e.target.checked) next.add(s.name);
                    else next.delete(s.name);
                    return next;
                  })
                }
              />
              <code>{s.name}</code>
              <span>{s.description}</span>
            </label>
          ))}
        </fieldset>
      )}

      {device && (
        <div className="oauth-device" role="status" data-testid={`oauth-device-${scheme.key}`}>
          <p>
            Open{' '}
            {device.verificationUri ? (
              <a href={device.verificationUriComplete ?? device.verificationUri} target="_blank" rel="noopener noreferrer">
                {device.verificationUri}
              </a>
            ) : (
              'the address your provider gave you'
            )}{' '}
            and enter this code:
          </p>
          <code className="oauth-code">{device.userCode}</code>
          <p className="auth-hint">Waiting for you to approve it there…</p>
        </div>
      )}

      {interactive && (
        <p className="auth-hint">
          {translate('Register this redirect URL with the provider:')} <code className="chip">{redirectUri()}</code>
        </p>
      )}

      <div className="oauth-actions">
        {status.text && (
          <span className={`oauth-status is-${status.kind}`} role={status.kind === 'error' ? 'alert' : 'status'}>
            {status.text}
          </span>
        )}
        <button type="button" className="btn btn-outline btn-sm" onClick={start} disabled={status.kind === 'busy'} data-testid={`oauth-${scheme.key}`}>
          {status.kind === 'busy' ? translate('Waiting…') : interactive ? translate('Sign in') : flow.kind === 'deviceCode' ? translate('Get a code') : translate('Get token')}
        </button>
      </div>
    </div>
  );
}

/**
 * Where the private key of a key-pair scheme is given. The key is read into a form the page
 * cannot read back and is kept in memory only: it is never stored, so it has to be added again
 * after the page is reloaded.
 */
function PrivateKeyField({ scheme, clientId }: { scheme: SecurityScheme; clientId: string }) {
  const id = clientId.trim();
  const [key, setKey] = useState<SigningKey | null>(() => keyFor(id) ?? null);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // The key belongs to the client id: follow the id as it is typed.
  useEffect(() => {
    if (key && id) rememberKey(id, key);
  }, [id, key]);
  useEffect(() => {
    if (!key && id && keyFor(id)) setKey(keyFor(id)!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const use = async (source: string) => {
    setProblem(null);
    try {
      const imported = await importSigningKey(source);
      setKey(imported);
      setText('');
      forgetTokens();
    } catch (err) {
      setProblem((err as Error).message);
    }
  };
  const remove = () => {
    if (id) forgetKey(id);
    forgetTokens();
    setKey(null);
  };
  const field = `auth-${scheme.key}-key`;

  return (
    <div className="key-field">
      <label htmlFor={field}>{translate('Private key')}</label>
      {key ? (
        <p className="key-loaded" role="status" data-testid={`key-loaded-${scheme.key}`}>
          <span>
            {translate('A {kind} key is loaded for this tab.', { kind: KEY_NAMES[key.algorithm] })} {!id && translate('Enter the client id it belongs to.')}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={remove}>
            {translate('Remove')}
          </button>
        </p>
      ) : (
        <>
          <textarea
            id={field}
            rows={4}
            spellCheck={false}
            autoComplete="off"
            placeholder={'-----BEGIN PRIVATE KEY-----\n…'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text.trim() && void use(text)}
            data-testid={`key-${scheme.key}`}
          />
          <div className="key-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={() => fileRef.current?.click()}>
              {translate('Choose a key file')}
            </button>
            <button type="button" className="btn btn-outline btn-sm" disabled={!text.trim()} onClick={() => void use(text)} data-testid={`key-use-${scheme.key}`}>
              {translate('Use this key')}
            </button>
            <input
              ref={fileRef}
              type="file"
              hidden
              accept=".pem,.key,.json,.jwk,.pk8,text/plain,application/json"
              aria-label={translate('Private key file')}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) await use(await file.text());
              }}
            />
          </div>
        </>
      )}
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
      <p className="auth-hint">{translate('The key stays in this browser tab, in memory only. It is never stored or sent: it is used to sign, and has to be added again after a reload.')}</p>
    </div>
  );
}

const KEY_NAMES = { 'ecdsa-p256-sha256': 'EC P-256', 'ecdsa-p384-sha384': 'EC P-384', ed25519: 'Ed25519', 'rsa-pss-sha512': 'RSA' } as const;

export function AuthDialog({
  schemes,
  auth,
  environment,
  oauthDefaults,
  onGrant,
  onToken,
  onSave,
  onClose,
}: {
  schemes: SecurityScheme[];
  auth: AuthValues;
  /** Name of the environment these credentials belong to, when there is more than one. */
  environment?: string;
  oauthDefaults?: KaggerOptions['oauth'];
  /** Called when an OAuth sign-in succeeds, with what is needed to renew that scheme's token. */
  onGrant?: (schemeKey: string, grant: OAuthGrant) => void;
  /** Called when a sign-in returns a token. It is kept at once, without waiting for "Save". */
  onToken?: (schemeKey: string, token: string) => void;
  onSave: (auth: AuthValues) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<AuthValues>(auth);
  return (
    <Dialog title={environment ? `${translate('Authorize')} · ${environment}` : translate('Authorize')} onClose={onClose}>
      <form
        className="dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(draft);
        }}
      >
        <p className="dialog-lead">
          {translate('Credentials are added to requests you send from this page and to the code samples. They are kept for this browser tab only.')}
        </p>
        {schemes.map((s, i) => {
          const d = describeScheme(s);
          return (
            <div className="auth-field" key={s.key}>
              <label htmlFor={`auth-${s.key}`}>
                <code>{s.key}</code>
                <span>{d.label}</span>
              </label>
              <input
                id={`auth-${s.key}`}
                type={s.keyPair ? 'text' : 'password'}
                autoFocus={i === 0}
                autoComplete="off"
                spellCheck={false}
                placeholder={d.placeholder}
                value={draft[s.key] ?? ''}
                onChange={(e) => setDraft((v) => ({ ...v, [s.key]: e.target.value }))}
              />
              <p className="auth-hint">
                {d.hint} {s.description}
              </p>
              {s.keyPair && <PrivateKeyField scheme={s} clientId={draft[s.key] ?? ''} />}
              {(s.flows.length > 0 || s.openIdConnectUrl) && (
                <OAuthSignIn
                  scheme={s}
                  defaults={oauthDefaults}
                  onToken={(token) => {
                    setDraft((v) => ({ ...v, [s.key]: token }));
                    onToken?.(s.key, token);
                  }}
                  onGrant={(grant) => onGrant?.(s.key, grant)}
                />
              )}
            </div>
          );
        })}
        <div className="dialog-actions">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={!Object.values(draft).some((v) => v?.trim())}
            onClick={async () => {
              const confirmed = await confirmAction({
                title: translate('Remove all credentials?'),
                message: translate('Every token and key entered here is removed from this tab. Requests will be sent without them.'),
                confirmLabel: translate('Remove credentials'),
                tone: 'danger',
              });
              if (confirmed) onSave({});
            }}
          >
            {translate('Clear all')}
          </button>
          <button type="submit" className="btn btn-primary">
            {translate('Save credentials')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function EnvironmentsDialog({
  servers,
  variables,
  custom,
  onSave,
  onClose,
}: {
  servers: Server[];
  /** Values chosen for server variables, by the server's default URL. */
  variables: Record<string, Record<string, string>>;
  custom: CustomEnvironment[];
  onSave: (custom: CustomEnvironment[], variables: Record<string, Record<string, string>>) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<CustomEnvironment[]>(custom);
  const [vars, setVars] = useState(variables);
  const setVar = (server: string, name: string, value: string) =>
    setVars((all) => ({ ...all, [server]: { ...all[server], [name]: value } }));
  const [problem, setProblem] = useState<string | null>(null);
  const update = (id: string, patch: Partial<CustomEnvironment>) =>
    setDraft((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  const add = () =>
    setDraft((list) => [...list, { id: `custom:${Date.now().toString(36)}${list.length}`, name: '', url: '' }]);

  const save = () => {
    const cleaned: CustomEnvironment[] = [];
    for (const env of draft) {
      const name = env.name.trim();
      const raw = env.url.trim();
      if (!name && !raw) continue; // an untouched row
      if (!name) return setProblem('Give every environment a name.');
      let url: URL;
      try {
        url = new URL(raw, location.href);
      } catch {
        return setProblem(`"${raw}" is not a valid URL.`);
      }
      if (!raw || !/^https?:$/.test(url.protocol)) return setProblem(`"${name}" needs an http or https base URL.`);
      cleaned.push({ id: env.id, name, url: url.toString().replace(/\/+$/, '') });
    }
    onSave(cleaned, vars);
  };

  return (
    <Dialog title={translate('Environments')} onClose={onClose}>
      <form
        className="dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p className="dialog-lead">
          {translate('An environment is a base URL with its own credentials. Switch between them from the top bar; requests and code samples follow.')}
        </p>
        <div>
          <div className="open-label">{translate('From the spec')}</div>
          <ul className="env-list">
            {servers.map((server) => (
              <li key={server.url} className={server.variables.length ? 'has-variables' : ''}>
                <span>{server.description || 'Server'}</span>
                <code>{serverUrl(server, vars[server.url])}</code>
                {server.variables.length > 0 && (
                  <div className="env-variables">
                    {server.variables.map((v) => {
                      const id = `server-var-${server.url}-${v.name}`;
                      const value = vars[server.url]?.[v.name] ?? v.default;
                      return (
                        <div className="env-variable" key={v.name} title={v.description}>
                          <label htmlFor={id}>
                            <code>{v.name}</code>
                          </label>
                          {v.options ? (
                            <Select id={id} size="sm" value={value} options={v.options.map((o) => ({ value: o, label: o }))} onChange={(next) => setVar(server.url, v.name, next)} />
                          ) : (
                            <input id={id} type="text" spellCheck={false} placeholder={v.default} value={value} onChange={(e) => setVar(server.url, v.name, e.target.value)} />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <div className="open-label">{translate('Your own')}</div>
          {draft.length === 0 && <p className="auth-hint">None yet. Add one for staging, a local server, and so on.</p>}
          {draft.map((env, i) => (
            <div className="env-row" key={env.id}>
              <input
                type="text"
                aria-label="Name"
                placeholder="Name, e.g. Staging"
                autoFocus={i === draft.length - 1 && !env.name}
                value={env.name}
                onChange={(e) => update(env.id, { name: e.target.value })}
              />
              <input
                type="text"
                aria-label="Base URL"
                placeholder="https://staging.example.com/v1"
                spellCheck={false}
                value={env.url}
                onChange={(e) => update(env.id, { url: e.target.value })}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove ${env.name || 'environment'}`}
                onClick={async () => {
                  // A row that was never saved has nothing to lose.
                  const saved = custom.some((x) => x.id === env.id);
                  const confirmed =
                    !saved ||
                    (await confirmAction({
                      title: translate('Remove “{name}”?', { name: env.name || '…' }),
                      message: translate('The environment and the credentials saved for it are removed when you save.'),
                      subject: env.url || undefined,
                      confirmLabel: translate('Remove environment'),
                      tone: 'danger',
                    }));
                  if (confirmed) setDraft((list) => list.filter((x) => x.id !== env.id));
                }}
              >
                <CloseIcon />
              </button>
            </div>
          ))}
          <button type="button" className="btn btn-outline btn-sm env-add" onClick={add} data-testid="env-add">
            {translate('Add environment')}
          </button>
        </div>
        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {translate('Cancel')}
          </button>
          <button type="submit" className="btn btn-primary">
            {translate('Save environments')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** View, edit and remove the variables saved for an environment. */
export function VariablesDialog({ scope, environment, onClose }: { scope: string; environment: string; onClose: () => void }) {
  const saved = useVariables(scope);
  const [rows, setRows] = useState(() => Object.entries(saved).map(([name, value], i) => ({ id: i, name, value })));
  const [problem, setProblem] = useState<string | null>(null);
  const update = (id: number, patch: { name?: string; value?: string }) => setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return (
    <Dialog title={`${translate('Variables')} · ${environment}`} onClose={onClose}>
      <form
        className="dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          const filled = rows.filter((r) => r.name.trim() || r.value);
          const bad = filled.find((r) => !isVariableName(r.name.trim()));
          if (bad) return setProblem(`"${bad.name}" is not a usable name. Use letters, digits, "_", "-" and ".", starting with a letter.`);
          setVariables(scope, Object.fromEntries(filled.map((r) => [r.name.trim(), r.value])));
          onClose();
        }}
      >
        <p className="dialog-lead">
          Write <code className="chip">{'{{name}}'}</code> in any console field or credential to insert a variable. Save
          one from a response with “Save a value as a variable”, or add it here. Kept for this browser tab only.
        </p>
        <div>
          {rows.length === 0 && <p className="auth-hint">No variables yet.</p>}
          {rows.map((row, i) => (
            <div className="env-row" key={row.id}>
              <input type="text" aria-label="Name" placeholder="name" spellCheck={false} autoFocus={i === rows.length - 1 && !row.name} value={row.name} onChange={(e) => update(row.id, { name: e.target.value })} />
              <input type="text" aria-label="Value" placeholder="value" spellCheck={false} value={row.value} onChange={(e) => update(row.id, { value: e.target.value })} />
              <button type="button" className="icon-btn" aria-label={`Remove ${row.name || 'variable'}`} onClick={() => setRows((list) => list.filter((r) => r.id !== row.id))}>
                <CloseIcon />
              </button>
            </div>
          ))}
          <button type="button" className="btn btn-outline btn-sm env-add" onClick={() => setRows((list) => [...list, { id: Date.now(), name: '', value: '' }])}>
            {translate('Add variable')}
          </button>
        </div>
        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {translate('Cancel')}
          </button>
          <button type="submit" className="btn btn-primary">
            {translate('Save variables')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const SEVERITY_LABEL = { error: 'Errors', warning: 'Warnings', info: 'Suggestions' } as const;

/** The spec health report: what would make this reference better, most serious first. */
export function LintDialog({ report, onPick, onClose }: { report: LintReport; onPick: (sectionId: string) => void; onClose: () => void }) {
  return (
    <Dialog title={translate('Spec health')} onClose={onClose}>
      <div className="dialog-body">
        <p className="dialog-lead">
          {report.issues.length
            ? translate('Things in the spec that make this reference harder to read or the console harder to use. Shown to you because the lint option is on; visitors of embedded docs do not see it.')
            : translate('No problems found. Every endpoint has what the reference and the console need.')}
        </p>
        {(['error', 'warning', 'info'] as const).map((severity) => {
          const group = report.issues.filter((i) => i.severity === severity);
          if (!group.length) return null;
          return (
            <section key={severity} className={`lint-group lint-${severity}`}>
              <h3>
                {translate(SEVERITY_LABEL[severity])} <span>{group.length}</span>
              </h3>
              <ul>
                {group.map((issue, i) => (
                  <li key={i}>
                    {issue.sectionId ? (
                      <button type="button" className="link lint-where" onClick={() => onPick(issue.sectionId!)}>
                        {issue.where}
                      </button>
                    ) : (
                      <span className="lint-where">{issue.where}</span>
                    )}
                    <span className="lint-message">{issue.message}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}

/** The visitor's requests for this API: the ones saved by name, and the recent history. */
export function RequestsDialog({
  saved,
  entries,
  operations,
  onPickSaved,
  onDeleteSaved,
  onImport,
  onExport,
  onRun,
  onPick,
  onClear,
  onClose,
}: {
  saved: SavedRequest[];
  entries: HistoryEntry[];
  operations: Operation[];
  onPickSaved: (request: SavedRequest) => void;
  onDeleteSaved: (request: SavedRequest) => void;
  /** Imports from pasted or loaded text; returns what happened, or throws with a readable reason. */
  onImport: (text: string) => { added: number; skipped: string[] };
  onExport: () => void;
  /** Runs the saved requests in order; resolves `null` when the visitor backs out. */
  onRun: (onStep: (step: StepResult) => void) => Promise<RunReport | null>;
  onPick: (entry: HistoryEntry) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'saved' | 'history'>(saved.length || !entries.length ? 'saved' : 'history');
  const [importing, setImporting] = useState(false);
  const [text, setText] = useState('');
  const [result, setResult] = useState<{ ok: boolean; message: string; skipped?: string[] } | null>(null);
  const [run, setRun] = useState<{ steps: StepResult[]; done: boolean } | null>(null);
  const runAll = async () => {
    setRun({ steps: [], done: false });
    const report = await onRun((step) => setRun((current) => (current ? { ...current, steps: [...current.steps, step] } : current)));
    setRun(report ? { steps: report.steps, done: true } : null);
  };
  const tabs = [
    { id: 'saved' as const, label: translate('Saved ({n})', { n: saved.length }) },
    { id: 'history' as const, label: translate('History ({n})', { n: entries.length }) },
  ];
  const runImport = (source: string) => {
    try {
      const { added, skipped } = onImport(source);
      setResult({
        ok: added > 0,
        message: `${added} ${added === 1 ? 'request' : 'requests'} imported${skipped.length ? `, ${skipped.length} skipped because this API has no matching endpoint:` : '.'}`,
        skipped,
      });
      if (added) setText('');
    } catch (err) {
      setResult({ ok: false, message: (err as Error).message });
    }
  };

  return (
    <Dialog title={translate('Requests')} onClose={onClose}>
      <div className="dialog-body">
        <div
          className="requests-tabs"
          role="tablist"
          aria-label="Requests"
          onKeyDown={(e) => onTabListKeyDown(e, 2, tab === 'saved' ? 0 : 1, (i) => setTab(tabs[i].id))}
        >
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" className="requests-tab" aria-selected={tab === t.id} tabIndex={tab === t.id ? 0 : -1} onClick={() => setTab(t.id)} data-testid={`requests-tab-${t.id}`}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'saved' && (
          <>
            {saved.length ? (
              <ul className="history">
                {saved.map((request) => {
                  const op = operations.find((o) => o.id === request.opId);
                  return (
                    <li key={request.id} className="history-row">
                      <button type="button" className="history-item" onClick={() => onPickSaved(request)} disabled={!op}>
                        <span className={`method m-${op?.method ?? ''}`}>{op?.method ?? '—'}</span>
                        <span className="history-name">{request.name}</span>
                        <code className="history-path">{op?.path ?? 'endpoint no longer in the spec'}</code>
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Delete ${request.name}`} onClick={() => onDeleteSaved(request)}>
                        <CloseIcon />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="dialog-lead">
                {translate('Nothing saved yet. Use “Save…” in an endpoint’s console to keep a request by name, or import some below.')}
              </p>
            )}
            {run && (
              <div className="run-report" role="status" data-testid="run-report">
                <p className="run-summary">
                  {run.done
                    ? translate('{passed} passed, {failed} failed', { passed: run.steps.filter((s) => s.ok).length, failed: run.steps.filter((s) => !s.ok).length })
                    : translate('Running… {n} of {total}', { n: run.steps.length, total: saved.length })}
                </p>
                <ol>
                  {run.steps.map((step, i) => (
                    <li key={i} className={step.ok ? 'is-ok' : 'is-failed'}>
                      <span className="run-mark" aria-hidden="true">
                        {step.ok ? '✓' : '✗'}
                      </span>
                      <span className="run-name">{step.name}</span>
                      <span className="run-meta">{step.status ? `${step.status} · ${step.ms} ms` : ''}</span>
                      {(step.error || step.checks.some((c) => !c.ok)) && (
                        <ul>
                          {step.error && <li>{step.error}</li>}
                          {step.checks
                            .filter((c) => !c.ok)
                            .map((c) => (
                              <li key={c.label}>
                                {c.label}: {c.detail}
                              </li>
                            ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {importing && (
              <form
                className="open-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  runImport(text);
                }}
              >
                <label htmlFor="import-text">Paste a cURL command, a Postman collection or a Kagger export</label>
                <textarea id="import-text" rows={5} spellCheck={false} autoFocus placeholder={"curl -X POST 'https://api.example.com/things' -d '{…}'"} value={text} onChange={(e) => setText(e.target.value)} />
                <FilePicker id="import-file" name="the collection to import" accept=".json,application/json" files={[]} onChange={async (files) => files[0] && runImport(await files[0].text())}>
                  …or choose a file
                </FilePicker>
              </form>
            )}
            {result && (
              <div className={`import-result ${result.ok ? '' : 'form-error'}`} role={result.ok ? 'status' : 'alert'}>
                {result.message}
                {result.skipped && result.skipped.length > 0 && (
                  <ul>
                    {result.skipped.slice(0, 8).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="dialog-actions">
              <button type="button" className="btn btn-outline" onClick={() => void runAll()} disabled={!saved.length || (run !== null && !run.done)} data-testid="run-all">
                {translate('Run all')}
              </button>
              <button type="button" className="btn btn-ghost" onClick={onExport} disabled={!saved.length}>
                {translate('Export')}
              </button>
              {importing ? (
                <button type="button" className="btn btn-primary" onClick={() => runImport(text)} disabled={!text.trim()} data-testid="import-run">
                  Import
                </button>
              ) : (
                <button type="button" className="btn btn-outline" onClick={() => setImporting(true)} data-testid="import-open">
                  {translate('Import…')}
                </button>
              )}
            </div>
          </>
        )}

        {tab === 'history' &&
          (entries.length ? (
            <>
              <p className="dialog-lead">
                {translate('Requests you sent from this page, newest first. Pick one to load its inputs and response back into the console. Kept in this browser only.')}
              </p>
              <ul className="history">
                {entries.map((entry) => (
                  <li key={entry.id}>
                    <button type="button" className="history-item" onClick={() => onPick(entry)}>
                      <span className={`method m-${entry.method}`}>{entry.method}</span>
                      <code className="history-url" title={entry.url}>
                        {entry.url.replace(/^https?:\/\/[^/]+/, '')}
                      </code>
                      <span className={`status ${statusClass(entry.status)}`}>{entry.status}</span>
                      <span className="history-time">{timeAgo(entry.time)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="dialog-actions">
                <button type="button" className="btn btn-ghost" onClick={onClear}>
                  {translate('Clear history')}
                </button>
              </div>
            </>
          ) : (
            <p className="dialog-lead">{translate('Nothing yet. Requests you send with “Try it” will be listed here.')}</p>
          ))}
      </div>
    </Dialog>
  );
}

export function OpenSpecDialog({
  current,
  sampleUrl,
  onOpen,
  onClose,
}: {
  current: SpecSource;
  sampleUrl?: string;
  onOpen: (source: SpecSource) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState(current.kind === 'url' && current.url !== sampleUrl ? current.url : '');
  const [text, setText] = useState('');

  const readFile = async (file: File | undefined) => {
    if (file) onOpen({ kind: 'text', text: await file.text(), name: file.name });
  };

  return (
    <Dialog title="Open an OpenAPI spec" onClose={onClose}>
      <div className="dialog-body">
        <form
          className="open-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) onOpen({ kind: 'url', url: url.trim() });
          }}
        >
          <label htmlFor="spec-url">From a URL</label>
          <div className="open-inline">
            <input
              id="spec-url"
              type="url"
              autoFocus
              placeholder="https://example.com/openapi.yaml"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={!url.trim()}>
              Load
            </button>
          </div>
          <p className="auth-hint">The server has to allow cross-origin requests from this page.</p>
        </form>

        <div className="open-row">
          <span className="open-label">From a file</span>
          <FilePicker
            id="spec-file"
            name="the OpenAPI document"
            variant="zone"
            accept=".json,.yaml,.yml,application/json"
            files={[]}
            onChange={(files) => void readFile(files[0])}
          >
            Choose a JSON or YAML file
          </FilePicker>
        </div>

        <form
          className="open-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onOpen({ kind: 'text', text, name: 'Pasted spec' });
          }}
        >
          <label htmlFor="spec-text">Paste it</label>
          <textarea
            id="spec-text"
            rows={5}
            spellCheck={false}
            placeholder={'openapi: 3.0.3\ninfo:\n  title: My API'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="dialog-actions">
            {sampleUrl && (
              <button type="button" className="btn btn-ghost" onClick={() => onOpen({ kind: 'url', url: sampleUrl })}>
                Load the sample
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={!text.trim()}>
              Open pasted spec
            </button>
          </div>
        </form>
      </div>
    </Dialog>
  );
}
