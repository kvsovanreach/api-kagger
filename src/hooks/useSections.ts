import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import type { Host } from '../lib/host';
import type { ApiModel } from '../lib/openapi';
import { scrollerOf, scrollToSection } from '../lib/scroll';

interface Wanted {
  model: ApiModel | null;
  rootRef: RefObject<HTMLDivElement>;
  embeddedRef: MutableRefObject<boolean>;
  scrollTop: () => void;
  /** Embedded only: the section the host application asked for. */
  section: string | undefined;
  /** Opens a collapsed section when it becomes the target. */
  setFocusId: (id: string) => void;
  hostRef: MutableRefObject<Host | null>;
}

/**
 * Which section is in view, and where the page starts. On a page of its own Kagger
 * follows the URL hash and writes the section in view back to it; embedded, it starts
 * where the host asks and reports sections as events instead.
 */
export function useSections({ model, rootRef, embeddedRef, scrollTop, section, setFocusId, hostRef }: Wanted) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const latestSection = useRef(section);
  latestSection.current = section;

  // The host can move Kagger to a section, for example from its own router.
  useEffect(() => {
    if (!section || !model) return;
    setFocusId(section);
    scrollToSection(section);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  // Jump to the section named in the URL once the spec is on screen.
  useEffect(() => {
    if (!model) return;
    if (embeddedRef.current) {
      // The hash is the host's. Start at the section it asked for, if any.
      const wanted = latestSection.current;
      if (wanted) {
        setFocusId(wanted);
        requestAnimationFrame(() => scrollToSection(wanted));
      } else scrollTop();
      return;
    }
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) {
      setFocusId(id);
      requestAnimationFrame(() => scrollToSection(id));
    } else window.scrollTo(0, 0);

    // Also follow hash changes made outside the app (a pasted link, an in-page anchor).
    const onHashChange = (event: HashChangeEvent) => {
      // Read the hash from the event: by now the scroll spy may already have replaced
      // location.hash with the section that scrolled into place (Firefox does this first).
      const next = decodeURIComponent(new URL(event.newURL).hash.slice(1));
      if (!next) return;
      setFocusId(next);
      scrollToSection(next);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [model]);

  // Scroll spy: the active section is the last one whose top has passed the header.
  useEffect(() => {
    if (!model) return;
    let frame = 0;
    const root = rootRef.current;
    const scroller = scrollerOf(root);
    const within: ParentNode = scroller ?? document;
    const update = () => {
      frame = 0;
      let current: string | null = null;
      const base = scroller?.getBoundingClientRect().top ?? 0;
      for (const el of within.querySelectorAll<HTMLElement>('[data-section]')) {
        // Just below where a jump lands a section (80px), so short sections are not skipped over.
        if (el.getBoundingClientRect().top - base > 100) break;
        current = el.dataset.section ?? null;
      }
      const atBottom = scroller
        ? scroller.clientHeight + scroller.scrollTop >= scroller.scrollHeight - 2
        : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) {
        const all = within.querySelectorAll<HTMLElement>('[data-section]');
        current = all[all.length - 1]?.dataset.section ?? current;
      }
      setActiveId((prev) => {
        const next = current ?? 'intro';
        if (prev !== next) {
          if (scroller) hostRef.current?.emit('section', { section: next });
          else history.replaceState(null, '', `#${next}`);
        }
        return next;
      });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const source: HTMLElement | Window = scroller ?? window;
    source.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      source.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [model]);

  return { activeId, setActiveId };
}
