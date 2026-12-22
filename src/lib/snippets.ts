import type { BuiltRequest, FormValue } from './request';

export const LANGS = [
  { id: 'curl', label: 'cURL' },
  { id: 'js', label: 'JavaScript' },
  { id: 'python', label: 'Python' },
  { id: 'go', label: 'Go' },
  { id: 'java', label: 'Java' },
  { id: 'php', label: 'PHP' },
  { id: 'ruby', label: 'Ruby' },
  { id: 'csharp', label: 'C#' },
] as const;
export type Lang = (typeof LANGS)[number]['id'];

export const isLang = (value: unknown): value is Lang => LANGS.some((l) => l.id === value);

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

/** A double-quoted string literal that Go, Java and C# all read the same way. */
const dq = (value: string) =>
  JSON.stringify(value).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
/** A single-quoted string literal for PHP and Ruby, which do not interpolate inside them. */
const sq = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

const formText = (v: FormValue) => (isText(v) ? v : '');

function go(req: BuiltRequest): string {
  const imports = new Set(['fmt', 'io', 'net/http']);
  const setup: string[] = [];
  let bodyArg = 'nil';
  let contentTypeFromWriter = false;
  const fail = ['if err != nil {', '\tpanic(err)', '}'];

  if (req.formFields && req.form === 'multipart') {
    imports.add('bytes').add('mime/multipart');
    setup.push('var body bytes.Buffer', 'form := multipart.NewWriter(&body)');
    let files = 0;
    for (const [k, v] of req.formFields) {
      if (isText(v)) {
        setup.push(`form.WriteField(${dq(k)}, ${dq(v)})`);
        continue;
      }
      imports.add('os');
      const n = ++files === 1 ? '' : String(files);
      setup.push(
        `file${n}, err := os.Open(${dq(fileName(v))})`,
        ...fail,
        `defer file${n}.Close()`,
        `part${n}, _ := form.CreateFormFile(${dq(k)}, ${dq(fileName(v))})`,
        `io.Copy(part${n}, file${n})`,
      );
    }
    setup.push('form.Close()', '');
    bodyArg = '&body';
    contentTypeFromWriter = true;
  } else if (req.formFields) {
    imports.add('net/url').add('strings');
    // Built by hand rather than with url.Values, which would sort the fields.
    const pairs = req.formFields.map(([k, v], i) => `${dq(`${i ? '&' : ''}${encodeURIComponent(k)}=`)} + url.QueryEscape(${dq(formText(v))})`);
    setup.push(`form := ${pairs.join(' +\n\t\t') || '""'}`, 'body := strings.NewReader(form)', '');
    bodyArg = 'body';
  } else if (req.file) {
    imports.add('os');
    setup.push(`body, err := os.Open(${dq(fileName(req.file))})`, ...fail, 'defer body.Close()', '');
    bodyArg = 'body';
  } else if (req.body !== undefined) {
    imports.add('strings');
    // A raw (backtick) literal keeps JSON readable; fall back when the body contains a backtick.
    setup.push(`body := strings.NewReader(${req.body.includes('`') ? dq(req.body) : `\`${req.body}\``})`, '');
    bodyArg = 'body';
  }

  const headers = contentTypeFromWriter ? withoutContentType(req.headers) : Object.entries(req.headers);
  const lines = [
    ...setup,
    `req, err := http.NewRequest(${dq(req.method)}, ${dq(req.url)}, ${bodyArg})`,
    ...fail,
    ...headers.map(([k, v]) => `req.Header.Set(${dq(k)}, ${dq(v)})`),
    ...(contentTypeFromWriter ? ['req.Header.Set("Content-Type", form.FormDataContentType())'] : []),
    '',
    'res, err := http.DefaultClient.Do(req)',
    ...fail,
    'defer res.Body.Close()',
    '',
    'data, _ := io.ReadAll(res.Body)',
    'fmt.Println(res.Status)',
    'fmt.Println(string(data))',
  ];
  const importBlock = [...imports].sort().map((i) => `\t"${i}"`).join('\n');
  return `package main\n\nimport (\n${importBlock}\n)\n\nfunc main() {\n${lines.map((l) => (l ? `\t${l}` : '')).join('\n')}\n}`;
}

function java(req: BuiltRequest): string {
  const imports = new Set(['java.net.URI', 'java.net.http.HttpClient', 'java.net.http.HttpRequest', 'java.net.http.HttpResponse']);
  const setup: string[] = [];
  let publisher = 'HttpRequest.BodyPublishers.noBody()';
  let headers = Object.entries(req.headers);
  const extraHeaders: string[] = [];

  if (req.formFields && req.form === 'multipart') {
    imports.add('java.io.ByteArrayOutputStream').add('java.nio.charset.StandardCharsets');
    headers = withoutContentType(req.headers);
    setup.push('String boundary = "----kagger" + System.nanoTime();', 'ByteArrayOutputStream body = new ByteArrayOutputStream();');
    const write = (text: string) => `body.write((${text}).getBytes(StandardCharsets.UTF_8));`;
    for (const [k, v] of req.formFields) {
      if (isText(v)) {
        setup.push(write(`"--" + boundary + ${dq(`\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)}`));
      } else {
        imports.add('java.nio.file.Files').add('java.nio.file.Path');
        const head = `\r\nContent-Disposition: form-data; name="${k}"; filename="${fileName(v)}"\r\nContent-Type: application/octet-stream\r\n\r\n`;
        setup.push(write(`"--" + boundary + ${dq(head)}`), `body.write(Files.readAllBytes(Path.of(${dq(fileName(v))})));`, write('"\\r\\n"'));
      }
    }
    setup.push(write('"--" + boundary + "--\\r\\n"'), '');
    extraHeaders.push('.header("Content-Type", "multipart/form-data; boundary=" + boundary)');
    publisher = 'HttpRequest.BodyPublishers.ofByteArray(body.toByteArray())';
  } else if (req.formFields) {
    imports.add('java.net.URLEncoder').add('java.nio.charset.StandardCharsets');
    const enc = (text: string) => `URLEncoder.encode(${dq(text)}, StandardCharsets.UTF_8)`;
    const parts = req.formFields.map(([k, v], i) => `${dq(`${i ? '&' : ''}${encodeURIComponent(k)}=`)} + ${enc(formText(v))}`);
    setup.push(`String form = ${parts.join('\n    + ') || '""'};`, '');
    publisher = 'HttpRequest.BodyPublishers.ofString(form)';
  } else if (req.file) {
    imports.add('java.nio.file.Path');
    publisher = `HttpRequest.BodyPublishers.ofFile(Path.of(${dq(fileName(req.file))}))`;
  } else if (req.body !== undefined) {
    setup.push(`String body = ${dq(req.body)};`, '');
    publisher = 'HttpRequest.BodyPublishers.ofString(body)';
  }

  const body = [
    ...setup,
    'HttpRequest request = HttpRequest.newBuilder()',
    `    .uri(URI.create(${dq(req.url)}))`,
    ...headers.map(([k, v]) => `    .header(${dq(k)}, ${dq(v)})`),
    ...extraHeaders.map((h) => `    ${h}`),
    `    .method(${dq(req.method)}, ${publisher})`,
    '    .build();',
    '',
    'HttpResponse<String> response = HttpClient.newHttpClient()',
    '    .send(request, HttpResponse.BodyHandlers.ofString());',
    'System.out.println(response.statusCode());',
    'System.out.println(response.body());',
  ];
  return `${[...imports].sort().map((i) => `import ${i};`).join('\n')}\n\npublic class Main {\n    public static void main(String[] args) throws Exception {\n${body
    .map((l) => (l ? `        ${l.replace(/\n/g, '\n        ')}` : ''))
    .join('\n')}\n    }\n}`;
}

function php(req: BuiltRequest): string {
  const options = [`CURLOPT_CUSTOMREQUEST => ${sq(req.method)}`, 'CURLOPT_RETURNTRANSFER => true'];
  let headers = Object.entries(req.headers);
  let post: string | null = null;
  if (req.formFields && req.form === 'multipart') {
    headers = withoutContentType(req.headers); // curl adds the boundary itself
    const entries = req.formFields.map(([k, v]) => `        ${sq(k)} => ${isText(v) ? sq(v) : `new CURLFile(${sq(fileName(v))})`},`);
    post = `[\n${entries.join('\n')}\n    ]`;
  } else if (req.formFields) {
    const entries = req.formFields.map(([k, v]) => `        ${sq(k)} => ${sq(formText(v))},`);
    post = `http_build_query([\n${entries.join('\n')}\n    ])`;
  } else if (req.file) {
    post = `file_get_contents(${sq(fileName(req.file))})`;
  } else if (req.body !== undefined) {
    post = sq(req.body);
  }
  if (headers.length) options.push(`CURLOPT_HTTPHEADER => [\n${headers.map(([k, v]) => `        ${sq(`${k}: ${v}`)},`).join('\n')}\n    ]`);
  if (post !== null) options.push(`CURLOPT_POSTFIELDS => ${post}`);
  return `<?php\n\n$ch = curl_init(${sq(req.url)});\ncurl_setopt_array($ch, [\n${options.map((o) => `    ${o},`).join('\n')}\n]);\n\n$response = curl_exec($ch);\necho curl_getinfo($ch, CURLINFO_HTTP_CODE), "\\n";\necho $response, "\\n";\ncurl_close($ch);`;
}

function ruby(req: BuiltRequest): string {
  const verb = req.method[0] + req.method.slice(1).toLowerCase();
  const lines = ['require "net/http"', 'require "uri"', '', `uri = URI(${sq(req.url)})`, `request = Net::HTTP::${verb}.new(uri)`];
  // set_form and set_form_data choose the content type themselves.
  const headers = req.formFields ? withoutContentType(req.headers) : Object.entries(req.headers);
  for (const [k, v] of headers) lines.push(`request[${sq(k)}] = ${sq(v)}`);
  if (req.formFields && req.form === 'multipart') {
    const entries = req.formFields.map(([k, v]) => `  [${sq(k)}, ${isText(v) ? sq(v) : `File.open(${sq(fileName(v))})`}],`);
    lines.push(`request.set_form([\n${entries.join('\n')}\n], "multipart/form-data")`);
  } else if (req.formFields) {
    // A list of pairs rather than a hash, so repeated field names survive.
    const entries = req.formFields.map(([k, v]) => `  [${sq(k)}, ${sq(formText(v))}],`);
    lines.push(`request.set_form([\n${entries.join('\n')}\n], "application/x-www-form-urlencoded")`);
  } else if (req.file) {
    lines.push(`request.body = File.binread(${sq(fileName(req.file))})`);
  } else if (req.body !== undefined) {
    lines.push(`request.body = ${sq(req.body)}`);
  }
  lines.push(
    '',
    'response = Net::HTTP.start(uri.hostname, uri.port, use_ssl: uri.scheme == "https") do |http|',
    '  http.request(request)',
    'end',
    'puts response.code',
    'puts response.body',
  );
  return lines.join('\n');
}

const HTTP_METHODS_CSHARP: Record<string, string> = {
  GET: 'HttpMethod.Get', POST: 'HttpMethod.Post', PUT: 'HttpMethod.Put', PATCH: 'HttpMethod.Patch',
  DELETE: 'HttpMethod.Delete', HEAD: 'HttpMethod.Head', OPTIONS: 'HttpMethod.Options', TRACE: 'HttpMethod.Trace',
};

function csharp(req: BuiltRequest): string {
  const usings = new Set(['System', 'System.Net.Http']);
  const contentType = Object.entries(req.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1];
  // In .NET the content type belongs to the content, not the request headers.
  const headers = withoutContentType(req.headers);
  const lines = [
    'using var client = new HttpClient();',
    `using var request = new HttpRequestMessage(${HTTP_METHODS_CSHARP[req.method] ?? `new HttpMethod(${dq(req.method)})`}, ${dq(req.url)});`,
    ...headers.map(([k, v]) => `request.Headers.TryAddWithoutValidation(${dq(k)}, ${dq(v)});`),
  ];
  if (req.formFields && req.form === 'multipart') {
    // .NET writes field names unquoted unless they are quoted here, and some servers require the quotes.
    const quoted = (text: string) => dq(`"${text}"`);
    const entries = req.formFields.map(([k, v]) => {
      if (isText(v)) return `    { new StringContent(${dq(v)}), ${quoted(k)} },`;
      usings.add('System.IO');
      return `    { new StreamContent(File.OpenRead(${dq(fileName(v))})), ${quoted(k)}, ${quoted(fileName(v))} },`;
    });
    lines.push(`request.Content = new MultipartFormDataContent\n{\n${entries.join('\n')}\n};`);
  } else if (req.formFields) {
    usings.add('System.Collections.Generic');
    const entries = req.formFields.map(([k, v]) => `    new(${dq(k)}, ${dq(formText(v))}),`);
    lines.push(`request.Content = new FormUrlEncodedContent(new KeyValuePair<string, string>[]\n{\n${entries.join('\n')}\n});`);
  } else if (req.file) {
    usings.add('System.IO').add('System.Net.Http.Headers');
    lines.push(
      `request.Content = new StreamContent(File.OpenRead(${dq(fileName(req.file))}));`,
      `request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(${dq(contentType ?? 'application/octet-stream')});`,
    );
  } else if (req.body !== undefined) {
    usings.add('System.Text');
    lines.push(`request.Content = new StringContent(${dq(req.body)}, Encoding.UTF8, ${dq((contentType ?? 'text/plain').split(';')[0].trim())});`);
  }
  lines.push(
    '',
    'using var response = await client.SendAsync(request);',
    'Console.WriteLine((int)response.StatusCode);',
    'Console.WriteLine(await response.Content.ReadAsStringAsync());',
  );
  return `${[...usings].sort().map((u) => `using ${u};`).join('\n')}\n\n${lines.join('\n')}`;
}

const GENERATORS: Record<Lang, (req: BuiltRequest) => string> = { curl, js, python, go, java, php, ruby, csharp };

/** Why a sample whose credentials are made per request cannot be run as it stands. */
const UNSIGNED: Record<NonNullable<BuiltRequest['unsigned']>, string[]> = {
  signature: [
    'Not runnable as shown: the Signature-Input and Signature headers are placeholders.',
    'Every request is signed with your private key (HTTP Message Signatures, RFC 9421).',
  ],
  dpop: [
    'Not runnable as shown: the token and the DPoP proof are placeholders.',
    'The token is bound to your key, and each request needs a fresh proof signed with it (RFC 9449).',
  ],
  aws: [
    'Not runnable as shown: the Authorization header is a placeholder.',
    'Every request is signed with your secret key (AWS Signature Version 4).',
  ],
};

const HASH_COMMENTS = new Set<Lang>(['curl', 'python', 'ruby']);

export function renderSnippet(lang: Lang, req: BuiltRequest): string {
  const code = (GENERATORS[lang] ?? curl)(req);
  if (!req.unsigned) return code;
  const mark = HASH_COMMENTS.has(lang) ? '#' : '//';
  const note = UNSIGNED[req.unsigned].map((line) => `${mark} ${line}`).join('\n');
  // PHP only reads comments after its opening tag.
  return code.startsWith('<?php') ? code.replace(/^<\?php\n+/, `<?php\n\n${note}\n\n`) : `${note}\n${code}`;
}
