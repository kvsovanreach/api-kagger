// <Kagger /> for React applications: `import { Kagger } from 'api-kagger/react'`.
// Kagger brings its own renderer, so this is a thin wrapper around mount(): it works with
// React 17 and later and does not depend on which version the application uses.
import { createElement, useEffect, useRef } from 'react';
import { mount } from '../dist/lib/kagger.mjs';

/**
 * Props are Kagger's options (`url`, `spec`, `title`, `theme`, …) plus `className` and `style`
 * for the element it fills. `embedded` defaults to true, since inside an application Kagger
 * should scroll in its own box and leave the address bar to your router; give the element a
 * height. Pass `embedded={false}` on a page that is only the reference.
 */
export function Kagger({ className, style, ...options }) {
  const element = useRef(null);
  const instance = useRef(null);
  const latest = { embedded: true, ...options };

  // Mount once. Unmounting and mounting again (as StrictMode does in development) is fine.
  useEffect(() => {
    instance.current = mount(element.current, latest);
    return () => {
      instance.current?.unmount();
      instance.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every later render hands Kagger the current options.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else instance.current?.update(latest);
  });

  return createElement('div', { ref: element, className, style });
}

export default Kagger;
