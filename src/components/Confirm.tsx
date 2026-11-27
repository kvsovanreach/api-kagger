import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useModalFocus } from '../lib/a11y';
import { translate } from '../lib/i18n';

/**
 * Kagger's own confirmation prompt, used before anything that cannot be taken
 * back: sending a DELETE request, clearing history or credentials, and so on.
 *
 * Any code can ask with `await confirmAction({...})`; the single <ConfirmHost>
 * mounted in the app shows the prompt and resolves the promise.
 */

export interface ConfirmOptions {
  title: string;
  /** What will happen, in a sentence or two. */
  message: ReactNode;
  /** Label of the button that goes ahead; say what it does ("Clear history"), not "OK". */
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` is for destructive actions: the button is red and Cancel is the default. */
  tone?: 'danger' | 'default';
  /** The exact thing being acted on, shown in a code box (a URL, a name). */
  subject?: ReactNode;
  /**
   * Offers "Don't ask again in this tab" for prompts that would otherwise repeat.
   * The answer is kept in sessionStorage under this key.
   */
  rememberAs?: string;
  /** Turns the prompt into a question with a one-line answer (see `promptAction`). */
  input?: { label: string; initial?: string; placeholder?: string };
}

interface Pending extends ConfirmOptions {
  /** `false` when cancelled; `true`, or the typed text for a prompt with `input`. */
  resolve: (result: boolean | string) => void;
}

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const skipKey = (name: string) => `kagger.confirm.skip.${name}`;

function isSkipped(name: string | undefined): boolean {
  if (!name) return false;
  try {
    return sessionStorage.getItem(skipKey(name)) === '1';
  } catch {
    return false;
  }
}

/** Asks the user to confirm. Resolves `true` to go ahead, `false` when cancelled. */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (isSkipped(options.rememberAs)) return Promise.resolve(true);
  // One prompt at a time: a new question cancels one that was still open.
  pending?.resolve(false);
  return new Promise((resolve) => {
    pending = { ...options, resolve: (result) => resolve(result !== false) };
    notify();
  });
}

/** Asks for a short piece of text, such as a name. Resolves `null` when cancelled. */
export function promptAction(options: ConfirmOptions & { input: NonNullable<ConfirmOptions['input']> }): Promise<string | null> {
  pending?.resolve(false);
  return new Promise((resolve) => {
    pending = { ...options, resolve: (result) => resolve(typeof result === 'string' ? result : null) };
    notify();
  });
}

function settle(confirmed: boolean, remember: boolean, text?: string) {
  const current = pending;
  if (!current) return;
  pending = null;
  if (confirmed && remember && current.rememberAs) {
    try {
      sessionStorage.setItem(skipKey(current.rememberAs), '1');
    } catch {
      /* storage unavailable: just ask again next time */
    }
  }
  current.resolve(confirmed && text !== undefined ? text : confirmed);
  notify();
}

/** Renders the open prompt, if any. Mount once, inside the `.kagger` root. */
export function ConfirmHost() {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => pending,
  );
  // If the app goes away with a prompt open, treat it as cancelled.
  useEffect(() => () => settle(false, false), []);
  return current ? <ConfirmDialog key={current.title} prompt={current} /> : null;
}

function ConfirmDialog({ prompt }: { prompt: Pending }) {
  const ref = useRef<HTMLDivElement>(null);
  const [remember, setRemember] = useState(false);
  const [text, setText] = useState(prompt.input?.initial ?? '');
  const inputId = useId();
  const answer = prompt.input ? text.trim() : undefined;
  const canConfirm = !prompt.input || Boolean(answer);
  const titleId = useId();
  const bodyId = useId();
  const danger = prompt.tone === 'danger';
  useModalFocus(ref);

  useEffect(() => {
    // Capture phase, so Escape cancels this prompt without also closing a dialog underneath.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      settle(false, false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <div className="overlay overlay-confirm" onMouseDown={() => settle(false, false)}>
      <div
        className={`confirm ${danger ? 'is-danger' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        ref={ref}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* A form inside the dialog, so Enter in the text field and the submit button both confirm. */}
        <form
          className="confirm-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (canConfirm) settle(true, remember, answer);
          }}
        >
        <div className="confirm-body">
          <span className="confirm-mark" aria-hidden="true">
            {danger ? '!' : '?'}
          </span>
          <div className="confirm-text">
            <h2 id={titleId}>{prompt.title}</h2>
            <div id={bodyId}>
              <p>{prompt.message}</p>
              {prompt.subject && <code className="confirm-subject">{prompt.subject}</code>}
            </div>
            {prompt.input && (
              <div className="confirm-input">
                <label htmlFor={inputId}>{prompt.input.label}</label>
                <input
                  id={inputId}
                  type="text"
                  autoFocus
                  data-autofocus
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={prompt.input.placeholder}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  data-testid="confirm-input"
                />
              </div>
            )}
          </div>
        </div>
        <div className="confirm-foot">
          {prompt.rememberAs && (
            <label className="confirm-remember">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              {translate("Don't ask again in this tab")}
            </label>
          )}
          {/* For destructive actions the safe choice takes focus, so Enter cannot do damage by reflex. */}
          <button type="button" className="btn btn-outline" autoFocus={danger} data-autofocus={danger || undefined} onClick={() => settle(false, false)} data-testid="confirm-cancel">
            {prompt.cancelLabel ?? translate('Cancel')}
          </button>
          <button
            type="submit"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            autoFocus={!danger && !prompt.input}
            data-autofocus={(!danger && !prompt.input) || undefined}
            disabled={!canConfirm}
            data-testid="confirm-ok"
          >
            {prompt.confirmLabel}
          </button>
        </div>
        </form>
      </div>
    </div>
  );
}
