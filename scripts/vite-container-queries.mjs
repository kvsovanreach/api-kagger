// A Vite plugin: for every `@media (max-width: …) { … }` block in the stylesheet, adds the same
// rules as `@container kagger (max-width: …) { … }`. Embedded in another application, Kagger's
// root is a named container, so its layout follows the width it was given, not the window's.
export function containerQueries() {
  return {
    name: 'kagger-container-queries',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/src/styles.css')) return null;
      let extra = '';
      const pattern = /@media\s*(\(max-width:[^)]*\))\s*\{/g;
      for (let match = pattern.exec(code); match; match = pattern.exec(code)) {
        let depth = 1;
        let at = pattern.lastIndex;
        while (depth && at < code.length) {
          if (code[at] === '{') depth++;
          else if (code[at] === '}') depth--;
          at++;
        }
        extra += `\n@container kagger ${match[1]} {${code.slice(pattern.lastIndex, at - 1)}}\n`;
      }
      return { code: code + extra, map: null };
    },
  };
}
