/**
 * URLs that end up in a link or a new window come from the spec, from the
 * identity provider or from the host page's options. None of them may be a
 * `javascript:` (or other script-carrying) URL, which would run with the
 * page's own privileges when followed.
 */

const WEB = ['http:', 'https:'];

/**
 * Returns `value` as an absolute URL when it uses an allowed scheme, else null.
 * Relative URLs are resolved against the page and are therefore allowed.
 */
export function safeUrl(value: unknown, schemes: string[] = WEB): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim(), typeof location === 'undefined' ? 'http://localhost/' : location.href);
    return schemes.includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** For links a person follows: web pages and mail. */
export const safeLink = (value: unknown) => safeUrl(value, [...WEB, 'mailto:']);

/** For images: web, inline data and object URLs. A data URL must be an image. */
export function safeImage(value: unknown): string | null {
  if (typeof value === 'string' && /^data:/i.test(value.trim())) return /^data:image\//i.test(value.trim()) ? value.trim() : null;
  return safeUrl(value, [...WEB, 'blob:']);
}
