import { useEffect, useState, type ReactNode } from 'react';
import type { SecurityScheme } from '../lib/openapi';
import type { AuthValues } from '../lib/request';
import { CloseIcon, FileIcon } from './Icons';

export type SpecSource = { kind: 'url'; url: string } | { kind: 'text'; text: string; name: string };

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function describeScheme(s: SecurityScheme): { label: string; hint: string; placeholder: string } {
  if (s.type === 'apiKey') {
    return { label: 'API key', hint: `Sent as the ${s.name} ${s.in === 'query' ? 'query parameter' : s.in ?? 'header'}.`, placeholder: 'Your API key' };
  }
  if (s.type === 'http' && s.scheme === 'basic') {
    return { label: 'Basic auth', hint: 'Sent as a Basic Authorization header.', placeholder: 'username:password' };
  }
  const kind = s.type === 'oauth2' ? 'OAuth 2 access token' : s.type === 'openIdConnect' ? 'OpenID Connect token' : 'Bearer token';
  return { label: kind, hint: 'Sent as a Bearer Authorization header.', placeholder: 'Token' };
}

export function AuthDialog({
  schemes,
  auth,
  onSave,
  onClose,
}: {
  schemes: SecurityScheme[];
  auth: AuthValues;
  onSave: (auth: AuthValues) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<AuthValues>(auth);
  return (
    <Dialog title="Authorize" onClose={onClose}>
      <form
        className="dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(draft);
        }}
      >
        <p className="dialog-lead">
          Credentials are added to requests you send from this page and to the code samples. They are kept for this
          browser tab only.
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
                type="password"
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
            </div>
          );
        })}
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={() => onSave({})}>
            Clear all
          </button>
          <button type="submit" className="btn btn-primary">
            Save credentials
          </button>
        </div>
      </form>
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
          <label
            className="dropzone"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void readFile(e.dataTransfer.files[0]);
            }}
          >
            <FileIcon />
            <span>Choose a JSON or YAML file, or drop it here</span>
            <input type="file" accept=".json,.yaml,.yml,application/json" onChange={(e) => void readFile(e.target.files?.[0])} />
          </label>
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
