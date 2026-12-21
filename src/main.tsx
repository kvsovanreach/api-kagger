import { mount } from './kagger';
import khmerFontUrl from './khmer.css?url';

// The standalone app: reads the spec URL from `?spec=` and lets visitors open their own.
// `?url=` (the Swagger UI name) is accepted too, but the Vite dev server reserves it.
const params = new URLSearchParams(location.search);
const sampleUrl = `${import.meta.env.BASE_URL}sample.yaml`;
const theme = params.get('theme');

// Branding for this standalone app comes from the URL (?logo=…&logoLayout=cobrand) or,
// for a build of your own, from VITE_KAGGER_LOGO and VITE_KAGGER_LOGO_LAYOUT in .env.local.
const logo = params.get('logo') || import.meta.env.VITE_KAGGER_LOGO || undefined;
const layout = params.get('logoLayout') || import.meta.env.VITE_KAGGER_LOGO_LAYOUT;

/**
 * Signing in to the docs. In a build, the identity provider comes from the build's own settings
 * (VITE_KAGGER_LOGIN_ISSUER and VITE_KAGGER_LOGIN_CLIENT, with _REQUIRED=1 and _SCHEME=<key>):
 * a link must not be able to choose it, or anyone could send visitors to a sign-in page of
 * their own under this site's name. The ?login=…&client=… form only works on the dev server.
 */
function loginFrom() {
  const env = import.meta.env;
  if (env.VITE_KAGGER_LOGIN_ISSUER && env.VITE_KAGGER_LOGIN_CLIENT) {
    return { issuer: env.VITE_KAGGER_LOGIN_ISSUER as string, clientId: env.VITE_KAGGER_LOGIN_CLIENT as string, required: env.VITE_KAGGER_LOGIN_REQUIRED === '1', scheme: (env.VITE_KAGGER_LOGIN_SCHEME as string) || undefined };
  }
  if (env.DEV && params.get('login') && params.get('client')) {
    return { issuer: params.get('login')!, clientId: params.get('client')!, required: params.get('loginRequired') === '1', scheme: params.get('loginScheme') || undefined };
  }
  return undefined;
}

mount('#root', {
  logo,
  logoLayout: layout === 'cobrand' ? 'cobrand' : undefined,
  url: params.get('spec') || params.get('url') || sampleUrl,
  theme: theme === 'light' || theme === 'dark' ? theme : 'auto',
  allowOpenSpec: true,
  graphql: params.get('graphql') || undefined,
  languageSwitcher: true,
  // A built copy has no dev server behind it, so its console starts on the in-browser mock.
  mock: true,
  defaultServer: import.meta.env.DEV ? undefined : 'mock',
  locale: params.get('lang') || undefined,
  previous: params.get('previous') || undefined,
  lint: true,
  sampleUrl,
  login: loginFrom(),
  khmerFontUrl,
});
