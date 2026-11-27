import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Node } from 'yaml';

/** A place in the source text. Lines and columns start at 1; `endColumn` is exclusive. */
export interface Position {
  line: number;
  column: number;
  endColumn: number;
}

/** Where OpenAPI 3 keeps things that Swagger 2.0 keeps elsewhere, for specs linted after conversion. */
const SWAGGER_2: [string[], string[]][] = [
  [['components', 'schemas'], ['definitions']],
  [['components', 'securitySchemes'], ['securityDefinitions']],
  [['servers'], ['host']],
];

function walk(root: Node | null, pointer: string[]): { node: Node | null; depth: number } {
  let at: Node | null = root;
  let found: Node | null = null;
  let depth = 0;
  for (const key of pointer) {
    let next: Node | null = null;
    if (isMap(at)) {
      const pair = at.items.find((item) => isScalar(item.key) && String(item.key.value) === key);
      if (pair) {
        found = pair.key as Node;
        next = (pair.value as Node) ?? null;
      } else break;
    } else if (isSeq(at) && /^\d+$/.test(key) && at.items[Number(key)]) {
      next = at.items[Number(key)] as Node;
      found = next;
    } else break;
    depth++;
    at = next;
  }
  return { node: found, depth };
}

/**
 * Finds the key that `pointer` (a path of keys, e.g. `['paths', '/pets', 'get']`)
 * names in a JSON or YAML document. When the full path is not there, the
 * deepest part that is there is returned, so a finding still lands near its
 * cause. Null when the text cannot be read at all.
 */
export function locate(text: string, pointer: string[]): Position | null {
  const lineCounter = new LineCounter();
  let root: Node | null;
  try {
    root = parseDocument(text, { lineCounter, keepSourceTokens: false }).contents as Node | null;
  } catch {
    return null;
  }
  if (!root) return null;

  let best = walk(root, pointer);
  for (const [modern, legacy] of SWAGGER_2) {
    if (best.depth === pointer.length) break;
    if (modern.every((key, i) => pointer[i] === key)) {
      const other = walk(root, [...legacy, ...pointer.slice(modern.length)]);
      if (other.node && other.depth + modern.length - legacy.length > best.depth) best = other;
    }
  }
  const range = best.node?.range;
  if (!range) return { line: 1, column: 1, endColumn: 2 };
  const start = lineCounter.linePos(range[0]);
  const end = lineCounter.linePos(range[1]);
  return { line: start.line, column: start.col, endColumn: end.line === start.line ? Math.max(end.col, start.col + 1) : start.col + 1 };
}
