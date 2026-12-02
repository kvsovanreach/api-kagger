/**
 * A `pattern` in a spec is someone else's regular expression, run in the
 * reader's browser against whatever a server returns. Some expressions take
 * exponential time on the wrong input ("catastrophic backtracking") and would
 * freeze the page. JavaScript cannot interrupt a regular expression, so the
 * risky ones are recognised up front and skipped.
 */

const MAX_PATTERN = 1000;
const MAX_VALUE = 20_000;
const cache = new Map<string, RegExp | null>();

/**
 * True when a quantified group itself contains a quantifier or an alternation
 * that can match the same text two ways, e.g. `(a+)+`, `(a|a)*`, `(.*a){20}`.
 * This is the shape behind almost every catastrophic expression. It is a
 * heuristic: it also turns away some harmless patterns, which only means
 * those are not checked.
 */
export function looksCatastrophic(source: string): boolean {
  // One entry per open group: does it contain a quantifier or an alternation?
  const stack: { risky: boolean }[] = [];
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      continue;
    }
    if (c === '[') inClass = true;
    else if (c === '(') stack.push({ risky: false });
    else if (c === '|') {
      if (stack.length) stack[stack.length - 1].risky = true;
    } else if (c === ')') {
      const group = stack.pop();
      const next = source[i + 1];
      const repeated = next === '*' || next === '+' || (next === '{' && /^\{\d*,?\d*\}/.test(source.slice(i + 1)) && !/^\{[01]\}/.test(source.slice(i + 1)));
      if (group?.risky && repeated) return true;
      // What is inside a group still counts for the group around it.
      if (stack.length && (group?.risky || repeated)) stack[stack.length - 1].risky = true;
    } else if (c === '*' || c === '+' || (c === '{' && /^\{\d+,\d*\}/.test(source.slice(i)))) {
      if (stack.length) stack[stack.length - 1].risky = true;
    }
  }
  return false;
}

/**
 * Tests `value` against a pattern from a spec. Returns null when the pattern
 * cannot be compiled, is too long, looks catastrophic, or the value is too
 * long to test safely: in all those cases there is no verdict.
 */
export function testPattern(source: string, value: string): boolean | null {
  if (value.length > MAX_VALUE) return null;
  let regex = cache.get(source);
  if (regex === undefined) {
    regex = null;
    if (source.length <= MAX_PATTERN && !looksCatastrophic(source)) {
      try {
        regex = new RegExp(source, 'u');
      } catch {
        try {
          // Some valid patterns are not valid in unicode mode.
          regex = new RegExp(source);
        } catch {
          regex = null;
        }
      }
    }
    if (cache.size > 500) cache.clear();
    cache.set(source, regex);
  }
  return regex ? regex.test(value) : null;
}
