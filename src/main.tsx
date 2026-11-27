import { mount } from './kagger';

// The standalone app: reads the spec URL from `?url=` and lets visitors open their own.
const params = new URLSearchParams(location.search);
const sampleUrl = `${import.meta.env.BASE_URL}sample.yaml`;
const theme = params.get('theme');

mount('#root', {
  url: params.get('url') || sampleUrl,
  theme: theme === 'light' || theme === 'dark' ? theme : 'auto',
  allowOpenSpec: true,
  sampleUrl,
});
