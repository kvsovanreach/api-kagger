import { useEffect, useRef, useState, type ReactNode } from 'react';
import { onTabListKeyDown } from '../lib/a11y';
import { CheckIcon, CopyIcon, LinkIcon } from './Icons';

const JSON_TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

export function highlightJson(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of code.matchAll(JSON_TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) out.push(code.slice(last, at));
    if (m[1]) {
      out.push(
        <span key={key++} className={m[2] ? 'tk-key' : 'tk-str'}>
          {m[1]}
        </span>,
      );
      if (m[2]) out.push(m[2]);
    } else if (m[3]) {
      out.push(
        <span key={key++} className="tk-lit">
          {m[3]}
        </span>,
      );
    } else {
      out.push(
        <span key={key++} className="tk-num">
          {m[4]}
        </span>,
      );
    }
    last = at + m[0].length;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}

/** Copies text to the clipboard and reports "copied" for a moment afterwards. */
function useCopy(text: string | (() => string)): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(typeof text === 'function' ? text() : text);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard unavailable (e.g. insecure context) */
    }
  };
  return [copied, copy];
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, copy] = useCopy(text);
  return (
    <button type="button" className="icon-btn on-dark" onClick={copy} aria-label={copied ? 'Copied' : label} title={label}>
      {copied ? <CheckIcon /> : <CopyIcon />}
    </button>
  );
}

/** A labelled copy button for use on the dark code panels. */
export function CopyTextButton({ text, label, testId }: { text: string | (() => string); label: string; testId?: string }) {
  const [copied, copy] = useCopy(text);
  return (
    <button type="button" className="copy-text" onClick={copy} data-testid={testId}>
      {copied ? <CheckIcon /> : <CopyIcon />}
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </button>
  );
}

/** Copies a link to a section of the page; sits next to headings. */
export function CopyLinkButton({ sectionId, what }: { sectionId: string; what: string }) {
  const [copied, copy] = useCopy(() => `${location.origin}${location.pathname}${location.search}#${sectionId}`);
  const label = copied ? 'Link copied' : `Copy link to ${what}`;
  return (
    <button type="button" className={`copy-link ${copied ? 'is-copied' : ''}`} onClick={copy} aria-label={label} title={label}>
      {copied ? <CheckIcon /> : <LinkIcon />}
    </button>
  );
}

interface CodeCardProps {
  /** Left side of the header: a title or a set of tabs. */
  header: ReactNode;
  code: string;
  json?: boolean;
  footer?: ReactNode;
  empty?: string;
  /** Shown instead of the code, e.g. an image preview. */
  body?: ReactNode;
  /** A strip between the header and the content. */
  notice?: ReactNode;
}

/** The dark code panel used for request samples and responses. */
export function CodeCard({ header, code, json, footer, empty, body, notice }: CodeCardProps) {
  const highlight = json && code.length < 200_000;
  return (
    <div className="code-card">
      <div className="code-head">
        <div className="code-head-main">{header}</div>
        {code && !body && <CopyButton text={code} />}
      </div>
      {notice}
      {body ? (
        body
      ) : code ? (
        <pre className="code-body" tabIndex={0} aria-label="Code">
          <code>{highlight ? highlightJson(code) : code}</code>
        </pre>
      ) : (
        <div className="code-empty">{empty ?? 'No content'}</div>
      )}
      {footer}
    </div>
  );
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  const current = Math.max(0, items.findIndex((item) => item.id === value));
  return (
    <div
      className="tabs"
      role="tablist"
      aria-label={label}
      onKeyDown={(e) => onTabListKeyDown(e, items.length, current, (i) => onChange(items[i].id))}
    >
      {items.map((item, i) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={i === current}
          tabIndex={i === current ? 0 : -1}
          className={`tab ${i === current ? 'is-active' : ''}`}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
