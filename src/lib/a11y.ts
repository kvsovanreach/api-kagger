import { useEffect, useState, type KeyboardEvent, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function tabStops(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

/**
 * Makes a container behave as a modal for keyboard users: focus moves into it
 * when it opens (to an `autoFocus` element if there is one), Tab and Shift+Tab
 * cycle inside it, and focus returns to wherever it was when it closes.
 */
/** Open modals, outermost first. Only the top one traps focus, so a prompt can sit over a dialog. */
const openModals: HTMLElement[] = [];

export function useModalFocus(ref: RefObject<HTMLElement>): void {
  // Read during the first render: by the time effects run, an `autoFocus`
  // element inside the modal has already taken focus.
  const [previous] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    if (!container.contains(document.activeElement)) {
      // `data-autofocus` names the element that should start with focus. React's own
      // `autoFocus` only fires on the very first mount, which is not enough here.
      (container.querySelector<HTMLElement>('[data-autofocus]') ?? tabStops(container)[0] ?? container).focus();
    }
    openModals.push(container);

    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Tab' || openModals[openModals.length - 1] !== container) return;
      const stops = tabStops(container);
      if (!stops.length) {
        e.preventDefault();
        return;
      }
      const first = stops[0];
      const last = stops[stops.length - 1];
      const inside = container.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      openModals.splice(openModals.indexOf(container), 1);
      // Only hand focus back if it is still ours to give (it may have moved on purpose).
      if (previous?.isConnected && (container.contains(document.activeElement) || document.activeElement === document.body)) {
        // Without preventScroll, returning focus would yank the page back to the trigger,
        // undoing a jump the dialog just made (choosing a search result, for example).
        previous.focus({ preventScroll: true });
      }
    };
  }, [ref, previous]);
}

/**
 * Arrow-key handling for a row of tabs: Left/Right move (wrapping), Home and
 * End jump to the ends. The newly chosen tab is selected and focused.
 */
export function onTabListKeyDown(e: KeyboardEvent<HTMLElement>, count: number, current: number, select: (index: number) => void): void {
  let next: number;
  if (e.key === 'ArrowRight') next = (current + 1) % count;
  else if (e.key === 'ArrowLeft') next = (current - 1 + count) % count;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = count - 1;
  else return;
  e.preventDefault();
  select(next);
  const list = e.currentTarget;
  // Focus follows selection; wait for the re-render so the right tab is the Tab stop.
  requestAnimationFrame(() => list.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus());
}
