import { useEffect, useRef, useState } from 'react';
import { diffModels, type DiffReport } from '../lib/diff';
import { fetchSpec, loadDocument, type ApiModel } from '../lib/openapi';
import type { KaggerOptions } from '../lib/options';

/** What changed between this spec and the older versions given as `previous`, newest first. */
export function useChangeLog(model: ApiModel | null, previous: KaggerOptions['previous']): { changeLog: DiffReport[]; changesError: string | null } {
  // Compare with the previous version, when one was given.
  // One report per step back in time: current vs previous, previous vs the one before, …
  const [changeLog, setChangeLog] = useState<DiffReport[]>([]);
  const [changesError, setChangesError] = useState<string | null>(null);
  const previousKey = previous === undefined ? '' : JSON.stringify(previous);
  const latest = useRef(previous);
  latest.current = previous;
  useEffect(() => {
    setChangeLog([]);
    setChangesError(null);
    if (!model || !previousKey) return;
    let cancelled = false;
    (async () => {
      try {
        const given = latest.current!;
        const list = Array.isArray(given) ? given : [given];
        const reports: DiffReport[] = [];
        let newer = model;
        for (const previous of list) {
          const isUrl = typeof previous === 'string' && !/^\s*[{\n]|^\s*(openapi|swagger)\s*:/.test(previous);
          const text = isUrl ? await fetchSpec(previous) : typeof previous === 'string' ? previous : JSON.stringify(previous);
          const base = isUrl ? new URL(previous, location.href).href : location.href;
          const older = (await loadDocument(text, base)).model;
          reports.push(diffModels(older, newer));
          newer = older;
        }
        if (!cancelled) setChangeLog(reports);
      } catch (err) {
        if (!cancelled) setChangesError((err as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [model, previousKey]);
  return { changeLog, changesError };
}
