import { defineConfig } from 'vite';

// Builds dist/node/core.mjs: the browser-free core, for the command line.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist/node',
    emptyOutDir: true,
    target: 'node18',
    minify: false,
    lib: { entry: 'src/core.ts', formats: ['es'], fileName: () => 'core.mjs' },
  },
});
