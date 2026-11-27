import { mount } from './kagger';

// The standalone app: reads the spec URL from `?spec=` and lets visitors open their own.
// `?url=` (the Swagger UI name) is accepted too, but the Vite dev server reserves it.
const params = new URLSearchParams(location.search);
const sampleUrl = `${import.meta.env.BASE_URL}sample.yaml`;
const theme = params.get('theme');

mount('#root', {
  url: params.get('spec') || params.get('url') || sampleUrl,
  theme: theme === 'light' || theme === 'dark' ? theme : 'auto',
  allowOpenSpec: true,
  sampleUrl,
});
