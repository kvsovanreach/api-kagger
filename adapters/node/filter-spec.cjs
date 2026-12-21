'use strict';
/**
 * Removes from an OpenAPI document what an audience may not see, so that it
 * is not merely hidden by the page but absent from what is downloaded:
 *
 * - operations marked `x-internal: true` (unless `showInternal`),
 * - operations whose `x-kagger-roles` share no role with `roles`,
 *   either marker written on the operation or on its whole path, and also inside callbacks,
 * - then every component (schema, parameter, response…) and tag that only
 *   those operations used.
 *
 * The input is not modified. `x-kagger-roles` and `x-internal` are stripped
 * from what remains, so role names do not leak and the page shows all of it.
 */

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const KEPT_COMPONENTS = ['securitySchemes'];

/**
 * Whether an audience may see an operation. The markers may be written on the operation or on
 * the path item it belongs to, exactly as the page reads them: `x-internal` on either hides it,
 * and the operation's own `x-kagger-roles` take precedence over the path item's.
 */
function visible(operation, item, access) {
  if (!operation || typeof operation !== 'object') return true;
  if ((operation['x-internal'] === true || item?.['x-internal'] === true) && !access.showInternal) return false;
  const wanted = Array.isArray(operation['x-kagger-roles']) ? operation['x-kagger-roles'] : Array.isArray(item?.['x-kagger-roles']) ? item['x-kagger-roles'] : [];
  if (!wanted.length) return true;
  return wanted.some((role) => (access.roles ?? []).includes(role));
}

/** Every `#/components/<type>/<name>` reference found under `node`, as "type/name". */
function references(node, found = new Set()) {
  if (Array.isArray(node)) for (const child of node) references(child, found);
  else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') {
        const match = /^#\/(components\/[^/]+|definitions|parameters|responses)\/([^/]+)/.exec(value);
        if (match) found.add(`${match[1]}/${decodeURIComponent(match[2]).replace(/~1/g, '/').replace(/~0/g, '~')}`);
      } else if (key === 'mapping' && value && typeof value === 'object') {
        // Discriminator mappings reference schemas by plain strings.
        for (const target of Object.values(value)) references({ $ref: target }, found);
      } else references(value, found);
    }
  }
  return found;
}

function filterSpec(document, access = {}) {
  if (!document || typeof document !== 'object') return document;
  const doc = structuredClone(document);
  const removed = [];
  const keptTags = new Set();
  const removedTags = new Set();

  /** Filters a map of path items in place: `paths`, `webhooks`, or the body of a callback. */
  const prune = (items) => {
    if (!items || typeof items !== 'object') return;
    for (const [path, item] of Object.entries(items)) {
      if (!item || typeof item !== 'object') continue;
      const before = removed.length;
      for (const method of METHODS) {
        const operation = item[method];
        if (!operation) continue;
        if (visible(operation, item, access)) {
          for (const tag of operation.tags ?? []) keptTags.add(tag);
          // The decision has been made here, so the page is not asked to make it again.
          delete operation['x-kagger-roles'];
          delete operation['x-internal'];
          // Callbacks describe requests the API makes; an internal one is withheld like any other.
          const callbacks = operation.callbacks;
          if (callbacks && typeof callbacks === 'object') {
            for (const [name, callback] of Object.entries(callbacks)) {
              if (!callback || typeof callback !== 'object' || callback.$ref) continue;
              const had = Object.keys(callback).length;
              prune(callback);
              if (had && !Object.keys(callback).length) delete callbacks[name];
            }
            if (!Object.keys(callbacks).length) delete operation.callbacks;
          }
        } else {
          removed.push(operation);
          for (const tag of operation.tags ?? []) removedTags.add(tag);
          delete item[method];
        }
      }
      delete item['x-kagger-roles'];
      delete item['x-internal'];
      // A path with no operations left says nothing, and its name alone may say too much.
      if (removed.length > before && !METHODS.some((method) => item[method]) && !item.$ref) {
        // What the path item itself referenced (shared parameters) goes with it.
        removed.push(item);
        delete items[path];
      }
    }
  };
  for (const group of ['paths', 'webhooks']) prune(doc[group]);
  if (!removed.length) return doc;

  // Tags that only the removed operations used.
  if (Array.isArray(doc.tags)) doc.tags = doc.tags.filter((tag) => !removedTags.has(tag?.name) || keptTags.has(tag?.name));
  for (const group of doc['x-tagGroups'] ?? []) {
    if (Array.isArray(group?.tags)) group.tags = group.tags.filter((tag) => !removedTags.has(tag) || keptTags.has(tag));
  }

  // Components only the removed operations reached: found by walking what is still reachable.
  const stores = { ...Object.fromEntries(Object.entries(doc.components ?? {}).map(([type, store]) => [`components/${type}`, store])) };
  for (const legacy of ['definitions', 'parameters', 'responses']) if (doc[legacy] && typeof doc[legacy] === 'object') stores[legacy] = doc[legacy];
  const lookup = (id) => {
    const type = Object.keys(stores).find((key) => id.startsWith(`${key}/`));
    return type ? stores[type]?.[id.slice(type.length + 1)] : undefined;
  };
  const suspect = new Set();
  for (const operation of removed) for (const id of references(operation)) suspect.add(id);
  // Follow the suspects' own references: a schema used only by a removed schema goes too.
  for (const id of suspect) for (const next of references(lookup(id))) suspect.add(next);

  const { components: _components, definitions: _definitions, parameters: _parameters, responses: _responses, ...rest } = doc;
  const reachable = references(rest);
  for (const id of reachable) for (const next of references(lookup(id))) reachable.add(next);
  // Anything nobody referenced before stays: only what the removed operations brought in is dropped.
  for (const [type, store] of Object.entries(stores)) {
    if (!store || typeof store !== 'object' || KEPT_COMPONENTS.includes(type.replace('components/', ''))) continue;
    for (const name of Object.keys(store)) if (suspect.has(`${type}/${name}`) && !reachable.has(`${type}/${name}`)) delete store[name];
    if (type.startsWith('components/') && !Object.keys(store).length) delete doc.components[type.slice('components/'.length)];
  }
  return doc;
}

module.exports = { filterSpec };
