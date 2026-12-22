import { digestAuthorization, parseChallenge } from './digest';
import { exampleFromSchema } from './example';
import type { Media, Operation, Param, Schema, SecurityScheme } from './openapi';

export interface TryValues {
  /** Keyed by `${in}:${name}`. */
  params: Record<string, string>;
  /** Raw body text, for JSON and other text content types. */
  body: string;
  contentType: string | null;
  /** Text fields of a form body, by field name. */
  form: Record<string, string>;
  /** Files chosen for a form body, by field name. */
  files: Record<string, File[]>;
  /** The file chosen as the whole body, for binary content types. */
  bodyFile: File | null;
}

/** Credential per security scheme key. Basic auth is stored as `user:password`. */
export type AuthValues = Record<string, string>;

export type FormValue = string | File | { placeholder: string };

export interface BuiltRequest {
  /**
   * Set on a request built for a code sample when its credentials are computed per request, so
   * the headers shown are a shape and not something that can be sent as it stands.
   */
  unsigned?: 'signature' | 'dpop' | 'aws';
  method: string;
  url: string;
  headers: Record<string, string>;
  /** Text body. */
  body?: string;
  /** Form body, sent as `form` says. */
  formFields?: [string, FormValue][];
  form?: 'urlencoded' | 'multipart';
  /** Binary body: the chosen file, or a placeholder name for code samples. */
  file?: File | { placeholder: string };
  /** Cookies to send: API keys and parameters the spec places in a cookie. */
  cookies?: [string, string][];
  /** Credentials for HTTP Digest. The server's challenge is answered when the request is sent. */
  digest?: { username: string; password: string };
  /**
   * The body as the exact bytes to send, when they had to be fixed beforehand: a signed request's
   * signature covers a digest of them. Takes precedence over `body`, `formFields` and `file`.
   */
  rawBody?: Uint8Array;
}

export interface LiveResponse {
  status: number;
  statusText: string;
  ms: number;
  size: number;
  contentType: string;
  headers: [string, string][];
  /** `text` bodies are in `body`; `image` and `binary` ones are behind `blobUrl`. */
  kind: 'text' | 'image' | 'binary';
  body: string;
  blobUrl?: string;
  /** Suggested name when saving a non-text body. */
  filename?: string;
  /** Set for responses read as a stream (events, line-delimited JSON). */
  streamed?: boolean;
}

export interface FormField {
  name: string;
  schema: Schema;
  required: boolean;
  isFile: boolean;
  multiple: boolean;
}

export const paramKey = (p: Pick<Param, 'in' | 'name'>) => `${p.in}:${p.name}`;

const isJsonType = (ct: string) => /json/i.test(ct);
const formKind = (ct: string): BuiltRequest['form'] =>
  /x-www-form-urlencoded/i.test(ct) ? 'urlencoded' : /multipart\/form-data/i.test(ct) ? 'multipart' : undefined;
const isBinarySchema = (s: Schema | undefined) =>
  Boolean(s && (s.format === 'binary' || s.format === 'base64' || s.contentMediaType || s.contentEncoding));
const isBinaryType = (ct: string) => /octet-stream|^image\/|^audio\/|^video\/|\/pdf|\/zip|\/gzip/i.test(ct);

const mediaFor = (op: Operation, contentType: string | null): Media | undefined =>
  op.requestBody?.content.find((m) => m.contentType === contentType);

/** The fields of a form body, when its schema describes an object. */
export function formFieldsOf(media: Media | undefined): FormField[] | null {
  if (!media || !formKind(media.contentType)) return null;
  const properties = media.schema?.properties;
  if (!properties || typeof properties !== 'object') return null;
  const required: string[] = Array.isArray(media.schema?.required) ? media.schema.required : [];
  const multipart = formKind(media.contentType) === 'multipart';
  return Object.entries<Schema>(properties).map(([name, schema]) => {
    const fileList = schema?.type === 'array' && isBinarySchema(schema.items);
    return {
      name,
      schema: schema ?? {},
      required: required.includes(name),
      isFile: multipart && (isBinarySchema(schema) || fileList),
      multiple: fileList,
    };
  });
}

/** How the console should collect the body: a field-by-field form, one file, or free text. */
export function bodyMode(op: Operation, contentType: string | null): 'form' | 'file' | 'text' | 'none' {
  const media = mediaFor(op, contentType);
  if (!media) return 'none';
  if (formFieldsOf(media)) return 'form';
  if (!formKind(media.contentType) && !isJsonType(media.contentType) && (isBinaryType(media.contentType) || isBinarySchema(media.schema))) {
    return 'file';
  }
  return 'text';
}

const asText = (value: unknown) =>
  value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);

export function bodyExample(op: Operation, contentType: string | null): string {
  const media = mediaFor(op, contentType);
  if (!media || bodyMode(op, contentType) !== 'text') return '';
  if (!isJsonType(media.contentType) && !formKind(media.contentType)) {
    return typeof media.example === 'string' ? media.example : '';
  }
  const value = media.example ?? exampleFromSchema(media.schema, 'request');
  return value === null || value === undefined ? '' : JSON.stringify(value, null, 2);
}

function formExample(op: Operation, contentType: string | null): Record<string, string> {
  const media = mediaFor(op, contentType);
  const fields = formFieldsOf(media);
  if (!media || !fields) return {};
  const example = (media.example ?? {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const field of fields) {
    if (field.isFile) continue;
    out[field.name] = asText(example?.[field.name] ?? exampleFromSchema(field.schema, 'request'));
  }
  return out;
}

/** The body-related values for a content type; used on load and when the content type changes. */
export function bodyValues(op: Operation, contentType: string | null): Pick<TryValues, 'contentType' | 'body' | 'form' | 'files' | 'bodyFile'> {
  return { contentType, body: bodyExample(op, contentType), form: formExample(op, contentType), files: {}, bodyFile: null };
}

export function initialValues(op: Operation): TryValues {
  const params: Record<string, string> = {};
  for (const p of op.parameters) params[paramKey(p)] = asText(p.example ?? p.schema?.example);
  return { params, ...bodyValues(op, op.requestBody?.content[0]?.contentType ?? null) };
}

/** Names of required inputs that are still empty. */
export function missingRequired(op: Operation, values: TryValues): string[] {
  const missing = op.parameters.filter((p) => p.required && !values.params[paramKey(p)]?.trim()).map((p) => p.name);
  const mode = bodyMode(op, values.contentType);
  if (mode === 'form') {
    for (const field of formFieldsOf(mediaFor(op, values.contentType)) ?? []) {
      const filled = field.isFile ? (values.files[field.name]?.length ?? 0) > 0 : Boolean(values.form[field.name]?.trim());
      if (field.required && !filled) missing.push(field.name);
    }
  } else if (mode === 'file' && op.requestBody?.required && !values.bodyFile) {
    missing.push('body file');
  }
  return missing;
}

function looseFormFields(body: string): [string, FormValue][] | null {
  try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return Object.entries(parsed).map(([k, v]) => [k, asText(v)]);
  } catch {
    return null;
  }
}

/**
 * Turns the form state into a concrete request. With `placeholders` on, gaps
 * are filled with readable stand-ins (`{id}`, `<token>`) for code samples;
 * with it off, only what the user actually provided is sent.
 */
export function buildRequest(
  op: Operation,
  serverUrl: string,
  values: TryValues,
  schemes: SecurityScheme[],
  auth: AuthValues,
  placeholders: boolean,
): BuiltRequest {
  const headers: Record<string, string> = {};
  const query: [string, string][] = [];
  const cookies: [string, string][] = [];
  let digest: BuiltRequest['digest'];
  let unsigned: BuiltRequest['unsigned'];

  let path = op.requestPath ?? op.path;
  for (const p of op.parameters) {
    const value = values.params[paramKey(p)]?.trim() ?? '';
    if (p.in === 'path') {
      if (value) path = path.split(`{${p.name}}`).join(encodeURIComponent(value));
    } else if (p.in === 'query') {
      if (value) query.push([p.name, value]);
      else if (placeholders && p.required) query.push([p.name, `<${p.name}>`]);
    } else if (p.in === 'header') {
      if (value) headers[p.name] = value;
      else if (placeholders && p.required) headers[p.name] = `<${p.name}>`;
    } else if (p.in === 'cookie') {
      if (value) cookies.push([p.name, value]);
      else if (placeholders && p.required) cookies.push([p.name, `<${p.name}>`]);
    }
  }

  // Prefer the first alternative the user has full credentials for.
  const requirement =
    op.security.find((keys) => keys.every((k) => auth[k]?.trim())) ?? (placeholders ? op.security[0] : undefined);
  for (const key of requirement ?? []) {
    const scheme = schemes.find((s) => s.key === key);
    const value = auth[key]?.trim() ?? '';
    if (!scheme) continue;
    if (scheme.keyPair) {
      // Signed with the client's private key just before sending (see lib/keypairRequest); a code
      // sample can only show the shape. Nothing is added here for a real request.
      if (placeholders) {
        unsigned = scheme.keyPair.kind === 'signature' ? 'signature' : 'dpop';
        if (scheme.keyPair.kind === 'signature') {
          headers['Signature-Input'] = 'sig1=("@method" "@target-uri");created=<now>;expires=<now + 120>;nonce="<unique>";keyid="<client-id>";alg="<algorithm>"';
          headers.Signature = 'sig1=:<base64 signature>:';
        } else {
          headers.Authorization = 'DPoP <token>';
          headers.DPoP = '<proof signed with the same key>';
        }
      }
    } else if (scheme.aws) {
      // Signed just before sending (see lib/sigv4); a code sample can only show the shape.
      if (placeholders) unsigned = 'aws';
      if (placeholders) headers.Authorization = 'AWS4-HMAC-SHA256 Credential=<access-key>/<date>/<region>/<service>/aws4_request, SignedHeaders=host;x-amz-date, Signature=<signature>';
    } else if (scheme.type === 'apiKey' && scheme.name) {
      if (scheme.in === 'header') headers[scheme.name] = value || '<api-key>';
      else if (scheme.in === 'query') query.push([scheme.name, value || '<api-key>']);
      else if (scheme.in === 'cookie') cookies.push([scheme.name, value || '<api-key>']);
    } else if (scheme.type === 'http' && scheme.scheme === 'basic') {
      headers.Authorization = `Basic ${value ? btoa(value) : '<credentials>'}`;
    } else if (scheme.type === 'http' && scheme.scheme === 'digest') {
      // Digest answers a challenge from the server, so the header is computed when the request is sent.
      const colon = value.indexOf(':');
      if (value) digest = { username: colon < 0 ? value : value.slice(0, colon), password: colon < 0 ? '' : value.slice(colon + 1) };
      else headers.Authorization = 'Digest username="<username>", realm="<realm>", nonce="<nonce>", uri="<path>", response="<response>"';
    } else {
      headers.Authorization = `Bearer ${value || '<token>'}`;
    }
  }

  const search = query
    .map(([k, v]) => `${encodeURIComponent(k)}=${/^<.*>$/.test(v) ? v : encodeURIComponent(v)}`)
    .join('&');
  // A code sample can simply set the header; a browser cannot, so real requests carry the cookies separately.
  if (cookies.length && placeholders) headers.Cookie = cookies.map(([name, value]) => `${name}=${value}`).join('; ');
  const request: BuiltRequest = {
    method: op.method.toUpperCase(),
    url: `${serverUrl}${path}${search ? `?${search}` : ''}`,
    headers,
  };
  if (unsigned) request.unsigned = unsigned;
  if (cookies.length && !placeholders) request.cookies = cookies;
  if (digest) request.digest = digest;

  const contentType = values.contentType;
  if (op.method === 'get' || op.method === 'head' || !contentType) return request;

  const mode = bodyMode(op, contentType);
  if (mode === 'form') {
    const fields: [string, FormValue][] = [];
    for (const field of formFieldsOf(mediaFor(op, contentType)) ?? []) {
      if (field.isFile) {
        const files = values.files[field.name] ?? [];
        for (const file of files) fields.push([field.name, file]);
        if (!files.length && placeholders && field.required) fields.push([field.name, { placeholder: 'file' }]);
      } else if (values.form[field.name]?.trim()) {
        fields.push([field.name, values.form[field.name]]);
      }
    }
    if (fields.length) {
      request.headers['Content-Type'] = contentType;
      request.formFields = fields;
      request.form = formKind(contentType);
    }
  } else if (mode === 'file') {
    if (values.bodyFile || placeholders) {
      request.headers['Content-Type'] = contentType;
      request.file = values.bodyFile ?? { placeholder: 'file' };
    }
  } else if (values.body.trim()) {
    request.headers['Content-Type'] = contentType;
    const kind = formKind(contentType);
    const fields = kind ? looseFormFields(values.body) : null;
    if (kind && fields) {
      request.formFields = fields;
      request.form = kind;
    } else {
      request.body = values.body;
    }
  }
  return request;
}

const TEXT_TYPE = /json|^text\/|xml|javascript|x-www-form-urlencoded|yaml|csv|html/i;

function filenameFrom(disposition: string | null, url: string): string | undefined {
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(disposition ?? '');
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {
      /* fall through */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition ?? '');
  if (plain) return plain[1].trim();
  // `location` does not exist when this runs under Node (the command line).
  const last = new URL(url, typeof location === 'undefined' ? 'http://localhost/' : location.href).pathname.split('/').filter(Boolean).pop();
  return last || undefined;
}

/** Adds an extension taken from the MIME type when the name has none (`photo` → `photo.png`). */
function withExtension(name: string | undefined, mime: string): string | undefined {
  if (!name || /\.[A-Za-z0-9]{1,5}$/.test(name)) return name;
  const subtype = mime.split('/')[1]?.split('+')[0];
  const extension = { jpeg: 'jpg', 'svg': 'svg', plain: 'txt', 'octet-stream': 'bin' }[subtype ?? ''] ?? subtype;
  return extension && /^[a-z0-9]+$/i.test(extension) ? `${name}.${extension}` : name;
}

/** Content types that arrive piece by piece and are worth showing as they come. */
const STREAM_TYPE = /^text\/event-stream$|ndjson|jsonl|stream\+json|^application\/json-seq$/i;
/** How much of a long stream is kept; the oldest text is dropped beyond this. */
const STREAM_LIMIT = 500_000;

export interface SendHooks {
  /** Aborting stops the request; for a stream, what arrived so far is kept as the response. */
  signal?: AbortSignal;
  /** Called with the response so far each time a stream delivers more. */
  onStream?: (partial: LiveResponse) => void;
}

/**
 * The body as the bytes that will be sent, with the content type that goes with them. A request
 * that is signed needs this before it is sent: the signature covers a digest of the body, so the
 * body cannot be left to the browser to assemble (a multipart boundary, for one, would be its choice).
 */
export async function bodyBytes(req: BuiltRequest): Promise<{ body?: Uint8Array; contentType?: string }> {
  const encoder = new TextEncoder();
  if (req.rawBody) return { body: req.rawBody };
  if (req.formFields) {
    if (req.form === 'urlencoded') {
      return { body: encoder.encode(new URLSearchParams(req.formFields.map(([k, v]) => [k, typeof v === 'string' ? v : ''])).toString()), contentType: 'application/x-www-form-urlencoded' };
    }
    const boundary = `----kagger${Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    const quoted = (text: string) => text.replace(/"/g, '%22').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    const parts: Uint8Array[] = [];
    for (const [name, value] of req.formFields) {
      if (typeof value === 'string') {
        parts.push(encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${quoted(name)}"\r\n\r\n${value}\r\n`));
      } else if (value instanceof File) {
        parts.push(encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${quoted(name)}"; filename="${quoted(value.name)}"\r\nContent-Type: ${value.type || 'application/octet-stream'}\r\n\r\n`));
        parts.push(new Uint8Array(await value.arrayBuffer()), encoder.encode('\r\n'));
      }
    }
    parts.push(encoder.encode(`--${boundary}--\r\n`));
    const body = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let at = 0;
    for (const part of parts) {
      body.set(part, at);
      at += part.length;
    }
    return { body, contentType: `multipart/form-data; boundary=${boundary}` };
  }
  if (req.file instanceof File) return { body: new Uint8Array(await req.file.arrayBuffer()) };
  if (req.body !== undefined && req.body !== '') return { body: encoder.encode(req.body) };
  return {};
}

export async function sendRequest(req: BuiltRequest, hooks: SendHooks = {}): Promise<LiveResponse> {
  const headers = { ...req.headers };
  let body: BodyInit | undefined = req.body;

  if (req.rawBody) {
    // Signed bytes go out exactly as they were digested.
    body = req.rawBody as BodyInit;
  } else if (req.formFields) {
    if (req.form === 'urlencoded') {
      body = new URLSearchParams(req.formFields.map(([k, v]) => [k, typeof v === 'string' ? v : '']));
    } else {
      const data = new FormData();
      for (const [k, v] of req.formFields) {
        if (typeof v === 'string') data.append(k, v);
        else if (v instanceof File) data.append(k, v, v.name);
      }
      body = data;
      delete headers['Content-Type']; // the browser adds the multipart boundary
    }
  } else if (req.file instanceof File) {
    body = req.file;
  }

  // Cookies: a program sets the header; a page has to hand them to the browser, which only
  // accepts cookies for the page's own site. For an API elsewhere, the cookies the browser
  // already holds for it are sent along.
  let credentials: RequestCredentials | undefined;
  if (req.cookies?.length) {
    if (typeof document === 'undefined') {
      headers.Cookie = req.cookies.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('; ');
    } else {
      credentials = 'include';
      if (new URL(req.url, location.href).hostname === location.hostname) {
        for (const [name, value] of req.cookies) document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; path=/; SameSite=Lax`;
      }
    }
  }

  const started = performance.now();
  let res: Response;
  try {
    res = await fetch(req.url, { method: req.method, headers, body, signal: hooks.signal, credentials });
    if (req.digest && res.status === 401) {
      const challenge = parseChallenge(res.headers.get('www-authenticate'));
      // Without the challenge there is nothing to answer; the 401 is shown as it is.
      if (challenge) {
        const target = new URL(req.url, typeof location === 'undefined' ? undefined : location.href);
        headers.Authorization = await digestAuthorization(challenge, { method: req.method, uri: target.pathname + target.search }, req.digest);
        await res.body?.cancel().catch(() => undefined);
        res = await fetch(req.url, { method: req.method, headers, body, signal: hooks.signal, credentials });
      }
    }
  } catch (err) {
    if ((err as Error).message.includes('Digest')) throw err;
    if ((err as Error).name === 'AbortError') throw new Error('The request was stopped before a response arrived.');
    throw new Error(
      'The request never got a response. The server may be unreachable, or it may not allow cross-origin requests (CORS) from this page.',
    );
  }
  const contentType = res.headers.get('content-type') ?? '';
  const mime = contentType.split(';')[0].trim();

  // A stream is read as it arrives, so each event shows up without waiting for the end.
  if (STREAM_TYPE.test(mime) && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let received = 0;
    const snapshot = (): LiveResponse => ({
      status: res.status,
      statusText: res.statusText,
      ms: Math.round(performance.now() - started),
      size: received,
      contentType,
      headers: [...res.headers.entries()],
      kind: 'text',
      body: text,
      streamed: true,
    });
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        text += decoder.decode(value, { stream: true });
        if (text.length > STREAM_LIMIT) text = text.slice(text.indexOf('\n', text.length - STREAM_LIMIT) + 1);
        hooks.onStream?.(snapshot());
      }
    } catch (err) {
      // Stopped by the visitor: keep what arrived. Anything else is a real failure.
      if ((err as Error).name !== 'AbortError') throw new Error(`The stream broke off: ${(err as Error).message}`);
    }
    return snapshot();
  }

  const blob = await res.blob();
  const base = {
    status: res.status,
    statusText: res.statusText,
    ms: Math.round(performance.now() - started),
    size: blob.size,
    contentType,
    headers: [...res.headers.entries()],
  };

  // No content type usually means a small text or empty body.
  if (!blob.size || !mime || TEXT_TYPE.test(mime)) {
    return { ...base, kind: 'text', body: await blob.text() };
  }
  return {
    ...base,
    kind: mime.startsWith('image/') ? 'image' : 'binary',
    body: '',
    blobUrl: URL.createObjectURL(blob),
    filename: withExtension(filenameFrom(res.headers.get('content-disposition'), req.url), mime),
  };
}
