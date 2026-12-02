/**
 * Where Kagger scrolls. On a page of its own that is the window. Embedded in
 * another application (`embedded: true`) it is a box inside Kagger's root, so
 * the host page's scroll position is left alone.
 */

/** The embedded root an element lives in, or null on a page of Kagger's own. */
export const embeddedRoot = (el: Element | null | undefined): HTMLElement | null => el?.closest<HTMLElement>('.kagger.is-embedded') ?? null;

/** The scrolling box of the embedded root an element lives in, or null when the window scrolls. */
export const scrollerOf = (el: Element | null | undefined): HTMLElement | null => embeddedRoot(el)?.querySelector<HTMLElement>(':scope > .kagger-scroll') ?? null;

/**
 * The rectangle that fixed-position children are laid out in: the embedded
 * root, or the viewport. Coordinates are the viewport's, as from
 * getBoundingClientRect.
 */
export function frameOf(el: Element | null | undefined): { top: number; left: number; width: number; height: number } {
  const root = embeddedRoot(el);
  if (!root) return { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight };
  const rect = root.getBoundingClientRect();
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
}
