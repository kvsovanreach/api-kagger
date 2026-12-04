import { useEffect, useRef, useState } from 'react';
import { fetchSpec } from '../lib/openapi';
import type { KaggerOptions } from '../lib/options';
import type { GuidePage } from '../lib/search';

/** Guide pages, ready to render: the text that was given, or loaded from the page's URL. */
export function useGuidePages(wantedPages: KaggerOptions['pages']): GuidePage[] {
  const [pages, setPages] = useState<GuidePage[]>([]);
  const pagesKey = JSON.stringify(wantedPages ?? []);
  const latest = useRef(wantedPages);
  latest.current = wantedPages;
  useEffect(() => {
    let cancelled = false;
    const wanted = latest.current ?? [];
    const slugs = new Set<string>();
    const slugFor = (title: string) => {
      let slug = title.toLowerCase().replace(/[^a-z0-9\u1780-\u17ff]+/g, '-').replace(/^-|-$/g, '') || 'page';
      while (slugs.has(slug)) slug += '-2';
      slugs.add(slug);
      return slug;
    };
    Promise.all(
      wanted.map(async (page) => {
        const slug = slugFor(page.title);
        if (page.content !== undefined || !page.url) return { title: page.title, slug, markdown: page.content ?? '' };
        try {
          return { title: page.title, slug, markdown: await fetchSpec(page.url) };
        } catch (err) {
          return { title: page.title, slug, markdown: `This page could not be loaded: ${(err as Error).message}` };
        }
      }),
    ).then((loaded) => !cancelled && setPages(loaded));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagesKey]);
  return pages;
}
