/**
 * The Khmer half of the typeface is a separate stylesheet (kagger-khmer.css),
 * so pages without Khmer text do not pay for it. It is added the first time
 * Khmer text turns up: in the interface language, the options or the spec.
 */

const KHMER = /[ក-៿᧠-᧿]/;
const MARK = 'data-kagger-khmer';

export const hasKhmer = (text: string | undefined | null): boolean => Boolean(text && KHMER.test(text));

/** Where kagger-khmer.css lives: beside the kagger.css or kagger.js this page loaded. */
function siblingUrl(): string | null {
  const beside = (url: string | null | undefined, file: RegExp) => (url && file.test(url) ? url.replace(file, 'kagger-khmer.css$1') : null);
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"][href]')) {
    const found = beside(link.getAttribute('href'), /kagger\.css(\?[^#]*)?(#.*)?$/);
    if (found) return new URL(found, document.baseURI).href;
  }
  for (const script of document.querySelectorAll<HTMLScriptElement>('script[src]')) {
    const found = beside(script.getAttribute('src'), /kagger\.m?js(\?[^#]*)?(#.*)?$/);
    if (found) return new URL(found, document.baseURI).href;
  }
  return null;
}

/**
 * Adds the Khmer stylesheet once. `url` overrides where it is looked for;
 * `false` turns it off. When it cannot be found, Khmer text falls back to a
 * system font, which is the only effect.
 */
export function ensureKhmerFont(url?: string | false): void {
  if (url === false || typeof document === 'undefined' || document.querySelector(`[${MARK}]`)) return;
  // The linked-fonts stylesheet already declares the Khmer faces as files the browser fetches on demand.
  if (url === undefined && getComputedStyle(document.documentElement).getPropertyValue('--kagger-fonts').trim() === 'linked') return;
  const href = url ?? siblingUrl();
  if (!href) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute(MARK, '');
  document.head.appendChild(link);
}
