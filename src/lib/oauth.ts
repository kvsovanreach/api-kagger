/**
 * OAuth 2 sign-in for the request console.
 *
 * Authorization-code (with PKCE) and implicit flows open the provider in a
 * popup. The redirect comes back to this same page: when Kagger starts inside
 * such a popup it hands the result to the window that opened it and closes
 * (see `relayOAuthCallback`), so no separate callback page is needed.
 */

import { safeUrl } from './url';

export type OAuthFlowKind = 'authorizationCode' | 'implicit' | 'clientCredentials' | 'password' | 'deviceCode';

export interface OAuthFlow {
  kind: OAuthFlowKind;
  authorizationUrl?: string;
  tokenUrl?: string;
  /** For the device flow: where a device code is requested. */
  deviceAuthorizationUrl?: string;
  scopes: { name: string; description: string }[];
}

export interface OAuthInput {
  clientId: string;
  clientSecret: string;
  scopes: string[];
  username: string;
  password: string;
  /** Device flow: called with the code the visitor must enter. */
  onDevicePrompt?: (prompt: DevicePrompt) => void;
  /** Stops a flow that is waiting (the device flow polls until then). */
  signal?: AbortSignal;
}

export interface OAuthToken {
  accessToken: string;
  tokenType: string;
  /** Seconds until the token expires, when the provider says. */
  expiresIn?: number;
  /** Lets the token be renewed without signing in again, when the provider issues one. */
  refreshToken?: string;
  /** OpenID Connect: who signed in, when the `openid` scope was granted. */
  idToken?: string;
}

/** What is kept after a sign-in so the access token can be renewed without asking again. */
export interface OAuthGrant {
  refreshToken?: string;
  tokenUrl?: string;
  clientId: string;
  clientSecret: string;
  /** When the access token expires, as epoch milliseconds. */
  expiresAt?: number;
}

/** What to show while the device flow waits for the visitor to approve on another device. */
export interface DevicePrompt {
  userCode: string;
  verificationUri: string;
  /** A link that already contains the code, when the provider offers one. */
  verificationUriComplete?: string;
}

export const FLOW_LABELS: Record<OAuthFlowKind, string> = {
  authorizationCode: 'Authorization code',
  implicit: 'Implicit',
  clientCredentials: 'Client credentials',
  password: 'Password',
  deviceCode: 'Device code',
};

const MESSAGE_TYPE = 'kagger-oauth';

/** The URL to register with the provider as an allowed redirect. */
export function redirectUri(): string {
  return location.origin + location.pathname;
}

/**
 * If this page was opened as an OAuth redirect inside a popup, pass the
 * result to the opener and close. Returns true when that happened, in which
 * case the app should not render.
 */
export function relayOAuthCallback(): boolean {
  const query = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  const isCallback =
    query.has('state') && (query.has('code') || query.has('error')) ||
    hash.has('state') && (hash.has('access_token') || hash.has('error'));
  if (!isCallback || !window.opener || window.opener === window) return false;
  const params = Object.fromEntries([...query, ...hash]);
  try {
    window.opener.postMessage({ type: MESSAGE_TYPE, params }, location.origin);
  } finally {
    window.close();
  }
  return true;
}

function randomString(bytes = 32): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return base64Url(data);
}

function base64Url(data: Uint8Array): string {
  let binary = '';
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Opens the provider in a popup and waits for the redirect to come back. */
function authorizeInPopup(url: string, state: string): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    const width = 520;
    const height = 680;
    const left = window.screenX + Math.max(0, (window.outerWidth - width) / 2);
    const top = window.screenY + Math.max(0, (window.outerHeight - height) / 2);
    const popup = window.open(url, 'kagger-oauth', `popup,width=${width},height=${height},left=${left},top=${top}`);
    if (!popup) {
      reject(new Error('The sign-in window was blocked. Allow pop-ups for this page and try again.'));
      return;
    }

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closedPoll);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.data?.type !== MESSAGE_TYPE) return;
      const params: Record<string, string> = event.data.params ?? {};
      if (params.state !== state) return; // not ours
      cleanup();
      if (params.error) reject(new Error(params.error_description || `The provider refused: ${params.error}.`));
      else resolve(params);
    };
    // The result message is posted just before the popup closes, so give it a
    // moment to arrive before deciding the window was closed by hand.
    const closedPoll = window.setInterval(() => {
      if (!popup.closed) return;
      window.clearInterval(closedPoll);
      window.setTimeout(() => {
        cleanup();
        reject(new Error('The sign-in window was closed before it finished.'));
      }, 400);
    }, 300);
    window.addEventListener('message', onMessage);
  });
}

/** An endpoint named by the spec or by the provider: it must be a web address, never a script URL. */
function endpoint(value: string, what: string): string {
  const url = safeUrl(value);
  if (!url) throw new Error(`The ${what} is not an http(s) address, so it was not used.`);
  return url;
}

async function requestToken(tokenAddress: string, form: Record<string, string>, input: OAuthInput): Promise<OAuthToken> {
  const tokenUrl = endpoint(tokenAddress, 'token URL');
  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };
  const body = new URLSearchParams(form);
  // Confidential clients authenticate with HTTP Basic; public ones send only their id.
  if (input.clientSecret) headers.Authorization = `Basic ${btoa(`${input.clientId}:${input.clientSecret}`)}`;
  else if (input.clientId) body.set('client_id', input.clientId);

  let res: Response;
  try {
    res = await fetch(tokenUrl, { method: 'POST', headers, body });
  } catch {
    throw new Error(
      `Could not reach the token endpoint (${tokenUrl}). It may be down, or it may not allow cross-origin requests from this page.`,
    );
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text);
  } catch {
    /* some providers answer with form encoding or plain text */
    data = Object.fromEntries(new URLSearchParams(text));
  }
  if (!res.ok || typeof data.access_token !== 'string') {
    const reason = [data.error, data.error_description].filter(Boolean).join(': ') || `${res.status} ${res.statusText}`;
    throw new Error(`The token endpoint refused the request: ${String(reason)}.`);
  }
  const expires = Number(data.expires_in);
  return {
    accessToken: data.access_token,
    tokenType: typeof data.token_type === 'string' ? data.token_type : 'Bearer',
    expiresIn: Number.isFinite(expires) && expires > 0 ? expires : undefined,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
    idToken: typeof data.id_token === 'string' ? data.id_token : undefined,
  };
}

/** Exchanges a refresh token for a new access token. */
export function refreshOAuthToken(tokenUrl: string, refreshToken: string, client: { clientId: string; clientSecret: string }): Promise<OAuthToken> {
  return requestToken(tokenUrl, { grant_type: 'refresh_token', refresh_token: refreshToken }, { ...client, scopes: [], username: '', password: '' });
}

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(timer), reject(new Error('Sign-in was cancelled.'))), { once: true });
  });

/** The device flow (RFC 8628): show a code, then poll until the visitor approves it elsewhere. */
async function deviceFlow(flow: OAuthFlow, input: OAuthInput, scope: string): Promise<OAuthToken> {
  if (!flow.deviceAuthorizationUrl || !flow.tokenUrl) throw new Error('The spec does not give the URLs the device flow needs.');
  const body = new URLSearchParams({ client_id: input.clientId });
  if (scope) body.set('scope', scope);
  let grant: Record<string, unknown>;
  try {
    const res = await fetch(endpoint(flow.deviceAuthorizationUrl, 'device authorization URL'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body, signal: input.signal });
    grant = await res.json();
    if (!res.ok || typeof grant.device_code !== 'string') throw new Error(String(grant.error_description ?? grant.error ?? `${res.status} ${res.statusText}`));
  } catch (err) {
    throw new Error(`Could not start the device flow: ${(err as Error).message}.`);
  }
  input.onDevicePrompt?.({
    userCode: String(grant.user_code ?? ''),
    // The provider chooses these, and they become a link: only web addresses are passed on.
    verificationUri: safeUrl(grant.verification_uri ?? grant.verification_url) ?? '',
    verificationUriComplete: safeUrl(grant.verification_uri_complete) ?? undefined,
  });
  let interval = Math.max(1, Number(grant.interval) || 5) * 1000;
  const deadline = Date.now() + (Number(grant.expires_in) || 600) * 1000;
  while (Date.now() < deadline) {
    await pause(interval, input.signal);
    try {
      return await requestToken(flow.tokenUrl, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: String(grant.device_code) }, input);
    } catch (err) {
      const message = (err as Error).message;
      // These two mean "keep waiting"; anything else is final.
      if (message.includes('slow_down')) interval += 5000;
      else if (!message.includes('authorization_pending')) throw err;
    }
  }
  throw new Error('The code expired before it was approved.');
}

/**
 * Reads an OpenID Connect discovery document and turns it into the flows the
 * provider supports, so an `openIdConnect` scheme can sign in like an OAuth 2 one.
 */
export async function discoverOpenId(url: string): Promise<OAuthFlow[]> {
  let config: Record<string, unknown>;
  try {
    const res = await fetch(endpoint(url, 'OpenID Connect URL'), { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    config = await res.json();
  } catch (err) {
    throw new Error(`Could not read the provider's configuration at ${url} (${(err as Error).message}).`);
  }
  const text = (key: string) => {
    const value = config[key];
    if (typeof value !== 'string' || !value) return undefined;
    try {
      return safeUrl(new URL(value, url).toString()) ?? undefined;
    } catch {
      return undefined;
    }
  };
  const list = (key: string) => (Array.isArray(config[key]) ? (config[key] as unknown[]).map(String) : null);
  const authorizationUrl = text('authorization_endpoint');
  const tokenUrl = text('token_endpoint');
  // The spec's default when a provider does not list its grant types.
  const grants = list('grant_types_supported') ?? ['authorization_code', 'implicit'];
  const scopes = (list('scopes_supported') ?? ['openid']).map((name) => ({ name, description: '' }));

  const flows: OAuthFlow[] = [];
  if (grants.includes('authorization_code') && authorizationUrl && tokenUrl) flows.push({ kind: 'authorizationCode', authorizationUrl, tokenUrl, scopes });
  if (grants.includes('client_credentials') && tokenUrl) flows.push({ kind: 'clientCredentials', tokenUrl, scopes });
  if (grants.includes('password') && tokenUrl) flows.push({ kind: 'password', tokenUrl, scopes });
  if (grants.includes('implicit') && authorizationUrl) flows.push({ kind: 'implicit', authorizationUrl, scopes });
  const deviceAuthorizationUrl = text('device_authorization_endpoint');
  if (grants.includes('urn:ietf:params:oauth:grant-type:device_code') && deviceAuthorizationUrl && tokenUrl) {
    flows.push({ kind: 'deviceCode', deviceAuthorizationUrl, tokenUrl, scopes });
  }
  if (!flows.length) throw new Error('The provider does not offer a sign-in flow that can run in the browser.');
  return flows;
}

/** Runs one OAuth 2 flow to completion and returns the access token. */
export async function runOAuthFlow(flow: OAuthFlow, input: OAuthInput): Promise<OAuthToken> {
  const scope = input.scopes.join(' ');
  const needsClient = flow.kind !== 'password';
  if (needsClient && !input.clientId.trim()) throw new Error('Enter a client ID first.');

  if (flow.kind === 'deviceCode') return deviceFlow(flow, input, scope);
  if (flow.kind === 'clientCredentials' || flow.kind === 'password') {
    if (!flow.tokenUrl) throw new Error('The spec does not give a token URL for this flow.');
    const form: Record<string, string> =
      flow.kind === 'password'
        ? { grant_type: 'password', username: input.username, password: input.password }
        : { grant_type: 'client_credentials' };
    if (flow.kind === 'password' && (!input.username || !input.password)) throw new Error('Enter a username and password.');
    if (scope) form.scope = scope;
    return requestToken(flow.tokenUrl, form, input);
  }

  if (!flow.authorizationUrl) throw new Error('The spec does not give an authorization URL for this flow.');
  const state = randomString(16);
  // A `javascript:` address here would run in this page when the window opens.
  const url = new URL(endpoint(flow.authorizationUrl, 'authorization URL'));
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', redirectUri());
  url.searchParams.set('state', state);
  if (scope) url.searchParams.set('scope', scope);

  if (flow.kind === 'implicit') {
    url.searchParams.set('response_type', 'token');
    const params = await authorizeInPopup(url.toString(), state);
    if (!params.access_token) throw new Error('The provider did not return an access token.');
    const expires = Number(params.expires_in);
    return {
      accessToken: params.access_token,
      tokenType: params.token_type || 'Bearer',
      expiresIn: Number.isFinite(expires) && expires > 0 ? expires : undefined,
    };
  }

  if (!flow.tokenUrl) throw new Error('The spec does not give a token URL for this flow.');
  url.searchParams.set('response_type', 'code');
  // PKCE needs SubtleCrypto, which browsers only expose on HTTPS and localhost.
  const verifier = crypto.subtle ? randomString(48) : null;
  if (verifier) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    url.searchParams.set('code_challenge', base64Url(new Uint8Array(digest)));
    url.searchParams.set('code_challenge_method', 'S256');
  }
  const params = await authorizeInPopup(url.toString(), state);
  if (!params.code) throw new Error('The provider did not return an authorization code.');
  const form: Record<string, string> = { grant_type: 'authorization_code', code: params.code, redirect_uri: redirectUri() };
  if (verifier) form.code_verifier = verifier;
  return requestToken(flow.tokenUrl, form, input);
}
