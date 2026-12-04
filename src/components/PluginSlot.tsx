import { useEffect, useRef, useState } from 'react';
import type { Cleanup } from '../lib/plugins';

/**
 * An element handed to a plugin to fill. The plugin runs after the element is on the page and
 * again when `deps` change; what it returned is called first. A plugin that throws is reported in
 * the console (and, where the visitor is waiting for output, as a short note), so one broken
 * plugin does not take the page down.
 */
export function PluginSlot({ name, fill, deps, className = '', quiet = false }: { name: string; fill: (element: HTMLElement) => Cleanup; deps: unknown[]; className?: string; /** Say nothing on the page when the plugin fails; the console still does. */ quiet?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    setFailed(false);
    let cleanup: Cleanup;
    try {
      cleanup = fill(element);
    } catch (err) {
      console.error(`Kagger: the "${name}" plugin failed.`, err);
      setFailed(true);
    }
    return () => {
      try {
        if (typeof cleanup === 'function') cleanup();
      } catch (err) {
        console.error(`Kagger: the "${name}" plugin failed while cleaning up.`, err);
      }
      element.replaceChildren();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return (
    <>
      <div ref={ref} className={`plugin-slot plugin-${name.replace(/[^a-zA-Z0-9_-]+/g, '-')} ${className}`} data-plugin={name} />
      {failed && !quiet && <p className="plugin-failed">The “{name}” plugin could not show this.</p>}
    </>
  );
}
