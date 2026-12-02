// Shared by the browser bundle and the command line (plain JavaScript so Node
// can run it without a build step).

export const EXTERNAL_KEY = 'x-kagger-external';

/**
 * Pulls every externally referenced document into `doc` and rewrites the
 * references to point at the copies, so that afterwards the document only
 * contains local (`#/…`) references.
 *
 * External documents are stored under `doc['x-kagger-external'][<id>]`. A
 * reference inside an external document is resolved relative to that
 * document, and each document is fetched once however often it is used, so
 * reference cycles across files are safe.
 *
 * A document that cannot be loaded does not fail the whole spec: the
 * reference is replaced by a stub that says what went wrong.
 *
 * A document fetched over the network is not trusted with the local disk: it
 * may reference other web addresses, but never a `file:` one. Without that
 * rule, building docs from someone else's spec URL could copy any readable
 * file on the machine into the output. Only http(s) and file references are
 * followed at all.
 *
 * @param {any} doc The root document. Modified in place.
 * @param {string} baseUrl Absolute URL of the root document.
 * @param {{ fetchText: (url: string) => Promise<string>, parse: (text: string) => any, maxDocuments?: number }} io
 * @returns {Promise<{ documents: string[], problems: string[] }>} The URLs that were loaded, and what went wrong.
 */
export async function bundleExternalRefs(doc, baseUrl, { fetchText, parse, maxDocuments = 200 }) {
  /** @type {Map<string, { id: string, ok: boolean }>} */
  const documents = new Map();
  /** @type {Record<string, any>} */
  // No prototype, so a file called `__proto__.yaml` is stored like any other.
  const store = Object.create(null);
  /** External references found so far, rewritten once every document has settled. */
  const pendingRefs = [];
  const inFlight = new Set();
  const usedIds = new Set();
  const problems = [];

  const makeId = (url) => {
    const file = url.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? 'document';
    const stem = decodeURIComponent(file).replace(/\.(json|ya?ml)$/i, '').replace(/[^A-Za-z0-9_.-]+/g, '-') || 'document';
    let id = stem;
    for (let n = 2; usedIds.has(id); n++) id = `${stem}-${n}`;
    usedIds.add(id);
    return id;
  };

  // Starts loading a document the first time it is seen. Nothing waits on the
  // returned work from inside another document's walk, so files that reference
  // each other cannot deadlock.
  const request = (url) => {
    if (documents.has(url)) return;
    if (documents.size >= maxDocuments) {
      problems.push(`Skipped ${url}: more than ${maxDocuments} external documents.`);
      return;
    }
    const entry = { id: makeId(url), ok: false };
    documents.set(url, entry);
    const work = (async () => {
      try {
        const parsed = parse(await fetchText(url));
        store[entry.id] = parsed;
        entry.ok = true;
        walk(parsed, url, entry.id);
      } catch (err) {
        problems.push(`Could not load ${url}: ${err?.message ?? err}`);
      }
    })().finally(() => inFlight.delete(work));
    inFlight.add(work);
  };

  function walk(node, docUrl, docId) {
    if (Array.isArray(node)) {
      for (const child of node) walk(child, docUrl, docId);
      return;
    }
    if (!node || typeof node !== 'object') return;

    if (typeof node.$ref === 'string') {
      const ref = node.$ref;
      if (ref.startsWith('#')) {
        // A local reference inside an external document points into that document.
        if (docId) node.$ref = `#/${EXTERNAL_KEY}/${docId}${ref.slice(1)}`;
      } else {
        const hash = ref.indexOf('#');
        const file = hash < 0 ? ref : ref.slice(0, hash);
        const pointer = hash < 0 ? '' : ref.slice(hash + 1);
        let url = null;
        try {
          const target = new URL(file, docUrl);
          const fromDisk = docUrl.startsWith('file:');
          if (target.protocol === 'file:' && !fromDisk) {
            problems.push(`Skipped "${ref}": a document loaded from the network may not reference local files.`);
          } else if (!['http:', 'https:', 'file:'].includes(target.protocol)) {
            problems.push(`Skipped "${ref}": only http(s) and file references are followed.`);
          } else {
            url = target.href;
            request(url);
          }
        } catch {
          problems.push(`"${ref}" is not a valid reference.`);
        }
        pendingRefs.push({ node, ref, url, file, pointer });
      }
    }
    for (const [key, child] of Object.entries(node)) if (key !== '$ref') walk(child, docUrl, docId);
  }

  walk(doc, baseUrl, null);
  while (inFlight.size) await Promise.all(inFlight);

  for (const { node, ref, url, file, pointer } of pendingRefs) {
    const entry = url ? documents.get(url) : undefined;
    if (entry?.ok) {
      node.$ref = `#/${EXTERNAL_KEY}/${entry.id}${pointer}`;
    } else {
      delete node.$ref;
      node.description = `Could not load the external reference "${ref}".`;
      node['x-kagger-ref'] = (pointer || file).split('/').filter(Boolean).pop() ?? ref;
    }
  }

  if (Object.keys(store).length) doc[EXTERNAL_KEY] = { ...store };
  const loaded = [...documents].filter(([, entry]) => entry.ok).map(([url]) => url);
  return { documents: loaded, problems };
}
