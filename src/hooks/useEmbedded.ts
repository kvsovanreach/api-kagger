import { useLayoutEffect, useRef } from 'react';
import { scrollerOf } from '../lib/scroll';

/**
 * What the app shell needs to know about where it lives: on a page of its own, or
 * embedded in another application's page (see the `embedded` option).
 */
export function useEmbedded(wanted: boolean | undefined) {
  // Embedded in another application: scroll inside our own box and leave the address alone.
  const embedded = Boolean(wanted);
  const embeddedRef = useRef(embedded);
  embeddedRef.current = embedded;
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollTop = () => (scrollerOf(rootRef.current) ?? window).scrollTo(0, 0);
  // The stylesheet sizes sticky panels from the height available, which embedded is the root's, not the window's.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!embedded || !root || typeof ResizeObserver === 'undefined') return;
    const measure = () => root.style.setProperty('--kagger-h', `${root.clientHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--kagger-h');
    };
  }, [embedded]);
  return { embedded, embeddedRef, rootRef, scrollTop };
}
