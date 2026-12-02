import type { ApiModel } from './openapi';
import { discoverOpenId, runOAuthFlow, type DevicePrompt, type OAuthFlow } from './oauth';

/**
 * Gets an access token for one of the spec's OAuth 2 or OpenID Connect
 * schemes without a browser: with the client's own credentials when a secret
 * is given, otherwise with the device flow (a code to approve elsewhere).
 * Used by `kagger run` and `kagger verify`.
 */
export async function oauthTokenFor(
  model: ApiModel,
  schemeKey: string,
  input: { clientId: string; clientSecret?: string; scopes?: string[]; onDevicePrompt?: (prompt: DevicePrompt) => void; signal?: AbortSignal },
): Promise<string> {
  const scheme = model.securitySchemes.find((s) => s.key === schemeKey);
  if (!scheme) throw new Error(`The spec has no security scheme named "${schemeKey}". It has: ${model.securitySchemes.map((s) => s.key).join(', ') || 'none'}.`);
  let flows: OAuthFlow[] = scheme.flows;
  if (!flows.length && scheme.openIdConnectUrl) flows = await discoverOpenId(scheme.openIdConnectUrl);
  if (!flows.length) throw new Error(`"${schemeKey}" is not an OAuth 2 or OpenID Connect scheme.`);

  const wanted = input.clientSecret ? 'clientCredentials' : 'deviceCode';
  const flow = flows.find((f) => f.kind === wanted);
  if (!flow) {
    throw new Error(
      input.clientSecret
        ? `"${schemeKey}" does not offer the client credentials flow.`
        : `"${schemeKey}" does not offer the device flow. Pass --client-secret to sign in as the client itself, or a ready-made token with --auth ${schemeKey}=TOKEN.`,
    );
  }
  const token = await runOAuthFlow(flow, {
    clientId: input.clientId,
    clientSecret: input.clientSecret ?? '',
    scopes: input.scopes ?? [],
    username: '',
    password: '',
    onDevicePrompt: input.onDevicePrompt,
    signal: input.signal,
  });
  return token.accessToken;
}
