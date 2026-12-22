import { VERSION } from './lib/version';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { relayOAuthCallback } from './lib/oauth';
import type { KaggerOptions } from './lib/options';
import './styles.css';

export type { KaggerOptions };
export type { KaggerPlugin, PluginOperation, PluginResponse } from './lib/plugins';

export interface KaggerInstance {
  /** Re-render with new options (for example a different `url`). */
  update(options: KaggerOptions): void;
  /** Remove Kagger from the page. */
  unmount(): void;
}

/**
 * Renders the API reference into `target`. By default Kagger is a full-page
 * experience: it uses the window for scrolling and the URL hash for deep
 * links. Pass `embedded: true` to put it inside another application's page.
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

  // On a page of its own Kagger resets the page's margins; embedded, the page is not its business.
  if (!options.embedded) document.documentElement.classList.add('kagger-page');
  render(options);

  return {
    update: render,
    unmount() {
      root.unmount();
      document.documentElement.classList.remove('kagger-page');
    },
  };
}

export const version = VERSION;

/** Instances mounted from `data-kagger` attributes, in document order. */
export const mounted: KaggerInstance[] = [];

/**
 * Mounts Kagger into every element that carries its options as JSON in a `data-kagger`
 * attribute, so a page needs no inline script (which a strict Content-Security-Policy forbids):
 *
 *   <div data-kagger='{"url": "/openapi.json"}'></div>
 *   <script src="kagger.js"></script>
 *
 * Runs by itself when the script loads; call it again after adding such elements later.
 */
export function autoMount(root: ParentNode = document): KaggerInstance[] {
  const added: KaggerInstance[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('[data-kagger]:not([data-kagger-mounted])')) {
    let options: KaggerOptions = {};
    const text = el.getAttribute('data-kagger')?.trim();
    try {
      if (text) options = JSON.parse(text);
    } catch (err) {
      console.error('Kagger: the data-kagger attribute is not valid JSON.', err);
      continue;
    }
    el.setAttribute('data-kagger-mounted', '');
    added.push(mount(el, options));
  }
  mounted.push(...added);
  return added;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => autoMount(), { once: true });
  else autoMount();
}
