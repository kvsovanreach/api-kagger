import type { BuiltRequest, FormValue } from './request';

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

const fileName = (value: File | { placeholder: string }) => (value instanceof File ? value.name : value.placeholder);
const isText = (value: FormValue): value is string => typeof value === 'string';

function curl(req: BuiltRequest): string {
  const lines = [`curl -X ${req.method} ${sh(req.url)}`];
  const headers = req.form === 'multipart' ? withoutContentType(req.headers) : Object.entries(req.headers);
  for (const [k, v] of headers) lines.push(`-H ${sh(`${k}: ${v}`)}`);
  if (req.formFields) {
    for (const [k, v] of req.formFields) {
      if (req.form === 'multipart') lines.push(`-F ${sh(isText(v) ? `${k}=${v}` : `${k}=@${fileName(v)}`)}`);
      else lines.push(`--data-urlencode ${sh(`${k}=${isText(v) ? v : ''}`)}`);
    }
  } else if (req.file) {
    lines.push(`--data-binary ${sh(`@${fileName(req.file)}`)}`);
  } else if (req.body !== undefined) {
    lines.push(`-d ${sh(req.body)}`);
  }
  return lines.join(' \\\n  ');
}

function js(req: BuiltRequest): string {
  const options: string[] = [];
  if (req.method !== 'GET') options.push(`method: '${req.method}'`);
  const headers = req.form === 'multipart' ? withoutContentType(req.headers) : Object.entries(req.headers);
  if (headers.length) {
    options.push(`headers: ${indent(JSON.stringify(Object.fromEntries(headers), null, 2), 2)}`);
  }
  let setup = '';
  const pickFile = (value: File | { placeholder: string }) =>
    `const file = fileInput.files[0]; // ${fileName(value)}, from an <input type="file">\n`;
  if (req.formFields && req.form === 'multipart') {
    const firstFile = req.formFields.map(([, v]) => v).find((v) => !isText(v));
    const appends = req.formFields.map(([k, v]) => `form.append(${JSON.stringify(k)}, ${isText(v) ? JSON.stringify(v) : 'file'});`);
    setup = `${firstFile && !isText(firstFile) ? pickFile(firstFile) : ''}const form = new FormData();\n${appends.join('\n')}\n\n`;
    options.push('body: form');
  } else if (req.formFields) {
    const fields = Object.fromEntries(req.formFields.map(([k, v]) => [k, isText(v) ? v : '']));
    options.push(`body: new URLSearchParams(${indent(JSON.stringify(fields, null, 2), 2)})`);
  } else if (req.file) {
    setup = `${pickFile(req.file)}\n`;
    options.push('body: file');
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
  const parsed = tryJson(req.body);
  const sendsJson = !req.formFields && parsed.ok && /json/i.test(req.headers['Content-Type'] ?? '');
  // `json=`, `data=` with a dict and `files=` set the content type themselves.
  const headers = sendsJson || req.formFields ? withoutContentType(req.headers) : Object.entries(req.headers);
  if (headers.length) args.push(`headers=${py(Object.fromEntries(headers), 1)}`);
  if (req.formFields && req.form === 'multipart') {
    const entries = req.formFields.map(([k, v]) =>
      isText(v)
        ? `        ${JSON.stringify(k)}: (None, ${JSON.stringify(v)}),`
        : `        ${JSON.stringify(k)}: open(${JSON.stringify(fileName(v))}, "rb"),`,
    );
    args.push(`files={\n${entries.join('\n')}\n    }`);
  } else if (req.formFields) {
    args.push(`data=${py(Object.fromEntries(req.formFields.map(([k, v]) => [k, isText(v) ? v : ''])), 1)}`);
  } else if (req.file) {
    args.push(`data=open(${JSON.stringify(fileName(req.file))}, "rb")`);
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
