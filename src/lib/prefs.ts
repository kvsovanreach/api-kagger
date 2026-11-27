import { useSyncExternalStore } from 'react';
import { isLang, type Lang } from './snippets';

/**
 * The code-sample language is one choice for the whole page: picking it on
 * any endpoint changes every endpoint, and it is remembered for next time.
 */

const KEY = 'kagger.lang';
const listeners = new Set<() => void>();

function read(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* storage unavailable */
  }
  return 'curl';
}

let current: Lang | null = null;

export function setLanguage(lang: Lang): void {
  current = lang;
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((notify) => notify());
}

export function useLanguage(): Lang {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => (current ??= read()),
  );
}
