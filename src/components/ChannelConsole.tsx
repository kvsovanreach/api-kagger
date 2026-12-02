import { useEffect, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import type { Operation } from '../lib/openapi';
import { bodyExample } from '../lib/request';
import { PathText } from './OperationView';

/**
 * A live console for a WebSocket channel of an AsyncAPI document: connect,
 * watch what arrives, and send messages. One connection per channel section.
 */

interface Entry {
  id: number;
  direction: 'in' | 'out' | 'note';
  time: number;
  text: string;
}

const LOG_LIMIT = 200;
const pretty = (text: string) => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
};
const clock = (time: number) => new Date(time).toLocaleTimeString([], { hour12: false });

/** The address of a channel on a server, with `{placeholders}` filled in. */
export function channelUrl(serverUrl: string, channel: string, parameters: Record<string, string>): string {
  const path = channel.replace(/\{([^}]+)\}/g, (all, name: string) => (parameters[name]?.trim() ? encodeURIComponent(parameters[name].trim()) : all));
  if (/^wss?:\/\//i.test(path)) return path;
  return `${serverUrl.replace(/\/+$/, '')}${path === '/' ? '/' : `/${path.replace(/^\/+/, '')}`}`;
}

export function ChannelConsole({ op, serverUrl }: { op: Operation; serverUrl: string }) {
  const t = useT();
  const channel = op.requestPath ?? op.path;
  const names = [...channel.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
  const canSend = op.verb === 'pub';
  const [open, setOpen] = useState(false);
  const [parameters, setParameters] = useState<Record<string, string>>({});
  // The address can be edited, which is how a token or a query string is added: a browser
  // cannot set headers on a WebSocket.
  const [edited, setEdited] = useState<string | null>(null);
  const url = edited ?? channelUrl(serverUrl, channel, parameters);
  const [status, setStatus] = useState<'closed' | 'connecting' | 'open'>('closed');
  const [log, setLog] = useState<Entry[]>([]);
  const [message, setMessage] = useState(() => bodyExample(op, op.requestBody?.content[0]?.contentType ?? null));
  const socket = useRef<WebSocket | null>(null);
  const nextId = useRef(0);
  const logEnd = useRef<HTMLDivElement>(null);

  const add = (direction: Entry['direction'], text: string) =>
    setLog((entries) => [...entries.slice(-(LOG_LIMIT - 1)), { id: nextId.current++, direction, time: Date.now(), text }]);

  useEffect(() => () => socket.current?.close(), []);
  useEffect(() => {
    logEnd.current?.parentElement?.scrollTo({ top: logEnd.current.parentElement.scrollHeight });
  }, [log]);

  const connect = () => {
    if (names.some((name) => !parameters[name]?.trim()) && edited === null) {
      add('note', t('Fill in {names} first.', { names: names.filter((name) => !parameters[name]?.trim()).join(', ') }));
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      add('note', (err as Error).message);
      return;
    }
    socket.current = ws;
    setStatus('connecting');
    ws.onopen = () => {
      setStatus('open');
      add('note', t('Connected.'));
    };
    ws.onmessage = (event) => add('in', typeof event.data === 'string' ? event.data : t('(binary message, {n} bytes)', { n: (event.data as Blob).size ?? (event.data as ArrayBuffer).byteLength }));
    ws.onerror = () => add('note', t('The connection failed. The server may be unreachable, or it may refuse connections from this page.'));
    ws.onclose = (event) => {
      if (socket.current === ws) socket.current = null;
      setStatus('closed');
      add('note', event.reason ? t('Closed ({code}): {reason}', { code: event.code, reason: event.reason }) : t('Closed ({code}).', { code: event.code }));
    };
  };
  const disconnect = () => socket.current?.close(1000);
  const send = () => {
    if (!socket.current || socket.current.readyState !== WebSocket.OPEN || !message.trim()) return;
    socket.current.send(message);
    add('out', message);
  };

  return (
    <div className={`console channel-console ${open ? 'is-open' : ''}`}>
      <div className="console-bar">
        <span className={`method m-${op.method}`}>{op.verb}</span>
        <code className="console-url" title={url}>
          <PathText path={channel} />
        </code>
        <button type="button" className={open ? 'btn btn-ghost btn-sm' : 'btn btn-primary btn-sm'} onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid={`try-${op.id}`}>
          {open ? t('Close') : t('Try it')}
        </button>
      </div>
      {open && (
        <div className="console-form">
          {names.map((name) => (
            <div className="input-row" key={name}>
              <label htmlFor={`ws-${op.id}-${name}`}>
                <code>{name}</code>
                <span className="req" title="Required">*</span>
              </label>
              <input
                id={`ws-${op.id}-${name}`}
                type="text"
                spellCheck={false}
                value={parameters[name] ?? ''}
                disabled={status !== 'closed'}
                onChange={(e) => {
                  setEdited(null);
                  setParameters((current) => ({ ...current, [name]: e.target.value }));
                }}
              />
            </div>
          ))}
          <div className="input-row channel-address">
            <label htmlFor={`ws-url-${op.id}`}>{t('Address')}</label>
            <input id={`ws-url-${op.id}`} type="text" spellCheck={false} value={url} disabled={status !== 'closed'} onChange={(e) => setEdited(e.target.value)} data-testid={`ws-url-${op.id}`} />
          </div>
          <div className="channel-actions">
            <span className={`channel-status is-${status}`} role="status" data-testid={`ws-status-${op.id}`}>
              {status === 'open' ? t('Connected') : status === 'connecting' ? t('Connecting…') : t('Not connected')}
            </span>
            {status === 'closed' ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={connect} data-testid={`ws-connect-${op.id}`}>
                {t('Connect')}
              </button>
            ) : (
              <button type="button" className="btn btn-outline btn-sm" onClick={disconnect} data-testid={`ws-disconnect-${op.id}`}>
                {t('Disconnect')}
              </button>
            )}
          </div>

          {canSend && (
            <div className="channel-send">
              <label htmlFor={`ws-message-${op.id}`}>{t('Message')}</label>
              <textarea id={`ws-message-${op.id}`} rows={Math.min(12, Math.max(4, message.split('\n').length))} spellCheck={false} value={message} onChange={(e) => setMessage(e.target.value)} />
              <button type="button" className="btn btn-primary btn-sm" onClick={send} disabled={status !== 'open' || !message.trim()} data-testid={`ws-send-${op.id}`}>
                {t('Send message')}
              </button>
            </div>
          )}

          <div className="channel-log" tabIndex={0} role="log" aria-label={t('Messages')} data-testid={`ws-log-${op.id}`}>
            {log.length === 0 && <p className="channel-empty">{canSend ? t('Connect, then send a message. Whatever the server sends back appears here.') : t('Connect to see messages as they arrive.')}</p>}
            {log.map((entry) => (
              <div key={entry.id} className={`channel-entry is-${entry.direction}`}>
                <span className="channel-meta">
                  {clock(entry.time)} {entry.direction === 'in' ? `↓ ${t('received')}` : entry.direction === 'out' ? `↑ ${t('sent')}` : ''}
                </span>
                {entry.direction === 'note' ? <span>{entry.text}</span> : <pre>{pretty(entry.text)}</pre>}
              </div>
            ))}
            <div ref={logEnd} />
          </div>
          {log.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLog([])}>
              {t('Clear')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
