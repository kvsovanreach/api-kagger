import { scrollerOf } from '../lib/scroll';
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { OperationView, PathText } from './OperationView';

/**
 * Renders an operation only once it is near the viewport. Until then a light
 * placeholder holds its place (and its anchor, so deep links and the sidebar
 * keep working). Once rendered, a section stays rendered, so anything typed
 * into its console is kept.
 */

const callbacks = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | null = null;

function whenNear(el: Element, onNear: () => void): () => void {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer!.unobserve(entry.target);
        callbacks.get(entry.target)?.();
        callbacks.delete(entry.target);
      }
    },
    // Start rendering well before the section scrolls into view.
    { rootMargin: '1500px 0px' },
  );
  callbacks.set(el, onNear);
  observer.observe(el);
  return () => {
    observer!.unobserve(el);
    callbacks.delete(el);
  };
}

// Browsers with scroll anchoring keep the viewport steady when content above
// it changes height. Where it is missing (Safari), we correct the scroll
// position ourselves.
const hasScrollAnchoring = typeof CSS !== 'undefined' && CSS.supports('overflow-anchor', 'auto');

/** Rough height of an unrendered section, so the scrollbar is about right. */
const PLACEHOLDER_HEIGHT = 640;

type Props = ComponentProps<typeof OperationView> & { eager: boolean };

export function LazyOperation({ eager, ...props }: Props) {
  const [shown, setShown] = useState(eager || typeof IntersectionObserver === 'undefined');
  const placeholder = useRef<HTMLElement>(null);
  const replaced = useRef<{ top: number; height: number } | null>(null);
  const id = `op-${props.op.id}`;

  useEffect(() => {
    if (shown || !placeholder.current) return;
    const el = placeholder.current;
    const show = () => {
      const rect = el.getBoundingClientRect();
      replaced.current = { top: rect.top, height: rect.height };
      setShown(true);
    };
    const stop = whenNear(el, show);
    // Printing needs everything on the page.
    window.addEventListener('beforeprint', show);
    return () => {
      stop();
      window.removeEventListener('beforeprint', show);
    };
  }, [shown]);

  useLayoutEffect(() => {
    const was = replaced.current;
    if (!shown || !was) return;
    replaced.current = null;
    if (hasScrollAnchoring || was.top >= 0) return;
    const now = document.getElementById(id)?.getBoundingClientRect().height ?? was.height;
    if (now !== was.height) (scrollerOf(document.getElementById(id)) ?? window).scrollBy(0, now - was.height);
  }, [shown, id]);

  if (shown) return <OperationView {...props} />;

  const { op } = props;
  return (
    <section className="op op-placeholder" id={id} data-section={id} ref={placeholder} style={{ minHeight: PLACEHOLDER_HEIGHT }}>
      <div className="op-docs">
        <div className="op-endpoint">
          <span className={`method pill m-${op.method}`}>{op.verb ?? op.method}</span>
          <code className="op-path">
            <PathText path={op.path} />
          </code>
        </div>
        <h3 className={`op-title ${op.deprecated ? 'is-deprecated' : ''}`}>{op.summary || op.operationId || op.path}</h3>
      </div>
    </section>
  );
}
