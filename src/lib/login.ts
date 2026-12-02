import { discoverOpenId, refreshOAuthToken, runOAuthFlow } from './oauth';
import { safeUrl } from './url';

/**
 * Signing in to the documentation itself, through an OpenID Connect provider
 * such as Keycloak, Auth0 or Entra ID. A signed-in visitor's roles decide
 * which endpoints the page shows, and their token is sent when the spec is
 * fetched, so the server can leave out what they may not see.
 *
 * The page cannot keep a secret from the person using it: hiding endpoints
 * here is a convenience. What really protects a spec is the server checking
 * the token before it answers.
 */

export interface LoginOptions {
  /** The provider's issuer, e.g. `https://keycloak.example.com/realms/acme`. Its discovery document is read from here. */
  issuer: string;
  /** A public client registered for this page (authorization code with PKCE). */
  clientId: string;
  /** Scopes to ask for. Default `['openid', 'profile']`. */
  scopes?: string[];
  /** Show nothing but a sign-in prompt until the visitor has signed in. Default false. */
  required?: boolean;
  /**
   * Where the visitor's roles are in the token, as dot paths. By default Keycloak's places
   * (`realm_access.roles`, `resource_access.<clientId>.roles`) and the common `roles` and `groups`.
   */
  rolesClaim?: string | string[];
  /** A security scheme of the spec to fill with the visitor's token, so the console works at once. */
  scheme?: string;
  /**
   * Origins, besides the page's own, that may be sent the token when the spec is fetched.
   * The token is never sent anywhere else.
   */
  sendTokenTo?: string[];
}

export interface Session {
  accessToken: string;
  refreshToken?: string;
  tokenUrl?: string;
  /** Epoch milliseconds. */
  expiresAt?: number;
  /** What to call the visitor in the top bar. */
  name: string;
  roles: string[];
}

/** The claims inside a JWT, or null for an opaque token. The signature is not checked: this is for display only. */
export function claimsOf(token: string | undefined): Record<string, any> | null {
  const part = token?.split('.')[1];
  if (!part || token!.split('.').length !== 3) return null;
  try {
    const binary = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const json = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
    const claims = JSON.parse(json);
    return claims && typeof claims === 'object' ? claims : null;
  } catch {
    return null;
  }
}

const dig = (subject: any, path: string) => path.split('.').reduce((at, key) => (at && typeof at === 'object' ? at[key] : undefined), subject);

export function rolesFrom(claims: (Record<string, any> | null)[], options: Pick<LoginOptions, 'clientId' | 'rolesClaim'>): string[] {
  const paths = options.rolesClaim ? [options.rolesClaim].flat() : ['realm_access.roles', `resource_access.${options.clientId}.roles`, 'roles', 'groups'];
  const roles = new Set<string>();
  for (const claim of claims) {
    if (!claim) continue;
    for (const path of paths) {
      // A client id may contain dots, so that one path is read by hand.
      const value = path === `resource_access.${options.clientId}.roles` ? claim.resource_access?.[options.clientId]?.roles : dig(claim, path);
      for (const role of Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\s,]+/) : []) if (typeof role === 'string' && role) roles.add(role);
    }
  }
  return [...roles];
}

const discoveryUrl = (issuer: string) => `${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`;
const storageKey = (options: LoginOptions) => `kagger.login.${options.issuer}.${options.clientId}`;

function toSession(token: { accessToken: string; idToken?: string; refreshToken?: string; expiresIn?: number }, tokenUrl: string | undefined, options: LoginOptions, previous?: Session): Session {
  const access = claimsOf(token.accessToken);
  const id = claimsOf(token.idToken);
  const who = id ?? access;
  return {
    accessToken: token.accessToken,
    refreshToken: token.refreshToken ?? previous?.refreshToken,
    tokenUrl,
    expiresAt: token.expiresIn ? Date.now() + token.expiresIn * 1000 : typeof access?.exp === 'number' ? access.exp * 1000 : undefined,
    name: String(who?.name ?? who?.preferred_username ?? who?.email ?? previous?.name ?? ''),
    // A refresh may come back without an ID token; the roles in the access token are still read.
    roles: access || id ? rolesFrom([access, id], options) : (previous?.roles ?? []),
  };
}

/** Opens the provider's sign-in page and returns who signed in. */
export async function signIn(options: LoginOptions): Promise<Session> {
  const flows = await discoverOpenId(discoveryUrl(options.issuer));
  const flow = flows.find((f) => f.kind === 'authorizationCode');
  if (!flow) throw new Error('The provider does not offer the authorization code flow, which signing in needs.');
  const token = await runOAuthFlow(flow, { clientId: options.clientId, clientSecret: '', scopes: options.scopes ?? ['openid', 'profile'], username: '', password: '' });
  const session = toSession(token, flow.tokenUrl, options);
  saveSession(options, session);
  return session;
}

/** A session whose token is still good, renewing it when it is about to expire. Null when it cannot be renewed. */
export async function freshSession(options: LoginOptions, session: Session): Promise<Session | null> {
  if (session.expiresAt === undefined || session.expiresAt - Date.now() > 30_000) return session;
  if (!session.refreshToken || !session.tokenUrl) return session.expiresAt > Date.now() ? session : null;
  try {
    const token = await refreshOAuthToken(session.tokenUrl, session.refreshToken, { clientId: options.clientId, clientSecret: '' });
    const next = toSession(token, session.tokenUrl, options, session);
    saveSession(options, next);
    return next;
  } catch {
    return session.expiresAt > Date.now() ? session : null;
  }
}

/** The session kept for this tab, if it has not expired beyond renewal. */
export function loadSession(options: LoginOptions): Session | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(options)) ?? 'null') as Session | null;
    if (!saved || typeof saved.accessToken !== 'string' || !Array.isArray(saved.roles)) return null;
    if (saved.expiresAt !== undefined && saved.expiresAt < Date.now() && !saved.refreshToken) return null;
    return saved;
  } catch {
    return null;
  }
}

export function saveSession(options: LoginOptions, session: Session | null): void {
  try {
    if (session) sessionStorage.setItem(storageKey(options), JSON.stringify(session));
    else sessionStorage.removeItem(storageKey(options));
  } catch {
    /* storage unavailable: the visitor signs in again after a reload */
  }
}

/** Whether the visitor's token may accompany a request to `url`: the page's own origin, or one that was listed. */
export function maySendTokenTo(url: string, options: LoginOptions): boolean {
  const target = safeUrl(url);
  if (!target) return false;
  const origin = new URL(target).origin;
  if (origin === location.origin) return true;
  return (options.sendTokenTo ?? []).some((allowed) => {
    try {
      return new URL(allowed).origin === origin;
    } catch {
      return false;
    }
  });
}
