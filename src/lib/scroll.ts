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

/**
 * Scrolls to a section and keeps it pinned there for a moment: sections
 * around it may still be rendering and changing height. Any user input
 * releases the pin.
 */
export function scrollToSection(id: string) {
  const target = () => document.getElementById(id);
  // Embedded, only Kagger's own box moves; the page around it stays where it is.
  const scroller = scrollerOf(target());
  const top = (el: HTMLElement) => el.getBoundingClientRect().top - (scroller?.getBoundingClientRect().top ?? 0);
  const jump = (el: HTMLElement | null | undefined) => {
    if (!el) return;
    // 80px is the room the sticky top bar needs (see scroll-margin-top in the stylesheet).
    if (scroller) scroller.scrollTop += top(el) - (el.dataset.section === 'intro' ? 0 : 80);
    else el.scrollIntoView();
  };
  jump(target());
  const first = target();
  const offset = first ? top(first) : undefined;
  if (offset === undefined) return;

  const deadline = performance.now() + 700;
  let cancelled = false;
  const cancel = () => (cancelled = true);
  const inputs = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
  inputs.forEach((type) => window.addEventListener(type, cancel, { once: true, passive: true }));
  const pin = () => {
    const el = target();
    if (cancelled || !el || performance.now() > deadline) {
      inputs.forEach((type) => window.removeEventListener(type, cancel));
      return;
    }
    if (Math.abs(top(el) - offset) > 1) jump(el);
    requestAnimationFrame(pin);
  };
  requestAnimationFrame(pin);
}
