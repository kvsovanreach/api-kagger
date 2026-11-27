import { formFields, type BuiltRequest } from './request';

export const LANGS = [
  { id: 'curl', label: 'cURL' },
  { id: 'js', label: 'JavaScript' },
  { id: 'python', label: 'Python' },
] as const;
export type Lang = (typeof LANGS)[number]['id'];

const sh = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const indent = (s: string, n: number) => s.replace(/\n/g, `\n${' '.repeat(n)}`);

function tryJson(body: string | undefined): { ok: true; value: unknown } | { ok: false } {
  if (body === undefined) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(body) };
  } catch {
    return { ok: false };
  }
}

function withoutContentType(headers: Record<string, string>) {
  return Object.entries(headers).filter(([k]) => k.toLowerCase() !== 'content-type');
}

function curl(req: BuiltRequest): string {
  const lines = [`curl -X ${req.method} ${sh(req.url)}`];
  const fields = req.form && req.body !== undefined ? formFields(req.body) : null;
  const headers = req.form === 'multipart' ? withoutContentType(req.headers) : Object.entries(req.headers);
  for (const [k, v] of headers) lines.push(`-H ${sh(`${k}: ${v}`)}`);
  if (fields) {
    for (const [k, v] of fields) lines.push(`${req.form === 'multipart' ? '-F' : '--data-urlencode'} ${sh(`${k}=${v}`)}`);
  } else if (req.body !== undefined) {
    lines.push(`-d ${sh(req.body)}`);
  }
  return lines.join(' \\\n  ');
}

function js(req: BuiltRequest): string {
  const options: string[] = [];
  if (req.method !== 'GET') options.push(`method: '${req.method}'`);
  const fields = req.form && req.body !== undefined ? formFields(req.body) : null;
  const headers = req.form === 'multipart' ? withoutContentType(req.headers) : Object.entries(req.headers);
  if (headers.length) {
    options.push(`headers: ${indent(JSON.stringify(Object.fromEntries(headers), null, 2), 2)}`);
  }
  let setup = '';
  if (fields && req.form === 'multipart') {
    setup = `const form = new FormData();\n${fields.map(([k, v]) => `form.append(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n')}\n\n`;
    options.push('body: form');
  } else if (fields) {
    options.push(`body: new URLSearchParams(${indent(JSON.stringify(Object.fromEntries(fields), null, 2), 2)})`);
  } else if (req.body !== undefined) {
    const parsed = tryJson(req.body);
    options.push(
      parsed.ok
        ? `body: JSON.stringify(${indent(JSON.stringify(parsed.value, null, 2), 2)})`
        : `body: ${JSON.stringify(req.body)}`,
    );
  }
  const init = options.length ? `, {\n  ${options.join(',\n  ')},\n}` : '';
  return `${setup}const response = await fetch(${JSON.stringify(req.url)}${init});\n\nconst data = await response.json();\nconsole.log(data);`;
}

function py(value: unknown, level = 0): string {
  const pad = '    '.repeat(level + 1);
  const end = '    '.repeat(level);
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    return `[\n${value.map((v) => `${pad}${py(v, level + 1)},`).join('\n')}\n${end}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length) return '{}';
  return `{\n${entries.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${py(v, level + 1)},`).join('\n')}\n${end}}`;
}

function python(req: BuiltRequest): string {
  const args = [JSON.stringify(req.url)];
  const fields = req.form && req.body !== undefined ? formFields(req.body) : null;
  const parsed = tryJson(req.body);
  const sendsJson = !fields && parsed.ok && /json/i.test(req.headers['Content-Type'] ?? '');
  // `json=` and `files=` set the content type themselves.
  const headers = sendsJson || fields ? withoutContentType(req.headers) : Object.entries(req.headers);
  if (headers.length) args.push(`headers=${py(Object.fromEntries(headers), 1)}`);
  if (fields && req.form === 'multipart') {
    args.push(`files={\n${fields.map(([k, v]) => `        ${JSON.stringify(k)}: (None, ${JSON.stringify(v)}),`).join('\n')}\n    }`);
  } else if (fields) {
    args.push(`data=${py(Object.fromEntries(fields), 1)}`);
  } else if (sendsJson && parsed.ok) {
    args.push(`json=${py(parsed.value, 1)}`);
  } else if (req.body !== undefined) {
    args.push(`data=${JSON.stringify(req.body)}`);
  }
  return `import requests\n\nresponse = requests.${req.method.toLowerCase()}(\n${args.map((a) => `    ${a},`).join('\n')}\n)\n\nprint(response.status_code)\nprint(response.json())`;
}

export function renderSnippet(lang: Lang, req: BuiltRequest): string {
  if (lang === 'js') return js(req);
  if (lang === 'python') return python(req);
  return curl(req);
}
