import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { relayOAuthCallback } from './lib/oauth';
import type { KaggerOptions } from './lib/options';
import './styles.css';

export type { KaggerOptions };

export interface KaggerInstance {
  /** Re-render with new options (for example a different `url`). */
  update(options: KaggerOptions): void;
  /** Remove Kagger from the page. */
  unmount(): void;
}

/**
 * Renders the API reference into `target`. Kagger is a full-page experience:
 * it uses the window for scrolling and the URL hash for deep links, so give
 * it a dedicated page rather than a small box inside another layout.
 */
export function mount(target: string | Element, options: KaggerOptions = {}): KaggerInstance {
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el) throw new Error(`Kagger: mount target ${String(target)} was not found.`);

  // Inside an OAuth sign-in popup there is nothing to render: hand the result back and close.
  if (relayOAuthCallback()) return { update() {}, unmount() {} };

  const root = createRoot(el);
  const render = (opts: KaggerOptions) =>
    root.render(
      <StrictMode>
        <App options={opts} />
      </StrictMode>,
    );

  document.documentElement.classList.add('kagger-page');
  render(options);

  return {
    update: render,
    unmount() {
      root.unmount();
      document.documentElement.classList.remove('kagger-page');
    },
  };
}

export const version = __KAGGER_VERSION__;
