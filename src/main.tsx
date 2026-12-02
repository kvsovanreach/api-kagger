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
  // ?login=<issuer>&client=<clientId> lets visitors sign in through an OpenID Connect provider;
  // &loginRequired=1 asks for it before anything is shown, &loginScheme=<key> reuses the token in the console.
  login: params.get('login') && params.get('client')
    ? { issuer: params.get('login')!, clientId: params.get('client')!, required: params.get('loginRequired') === '1', scheme: params.get('loginScheme') || undefined }
    : undefined,
  khmerFontUrl,
});
