import { describe, expect, it } from 'vitest';

// These tests run without a browser, which is how Next.js, Nuxt and Remix first load a component's module.
describe('importing Kagger where there is no browser', () => {
  it('loads the module without touching browser globals', async () => {
    expect(typeof location).toBe('undefined');
    const kagger = await import('../src/kagger');
    expect(typeof kagger.mount).toBe('function');
    expect(typeof kagger.autoMount).toBe('function');
    expect(kagger.mounted).toEqual([]);
  });
});
