import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { containerQueries } from './scripts/vite-container-queries.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Builds the embeddable bundle: dist/lib/kagger.js (global `Kagger`),
// dist/lib/kagger.mjs (ES module) and dist/lib/kagger.css. React is bundled in
// so a single <script> tag is enough.
export default defineConfig({
  plugins: [react(), containerQueries()],
  publicDir: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __KAGGER_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir: 'dist/lib',
    emptyOutDir: true,
    // Inline the fonts so kagger.css stays the only stylesheet file to serve.
    assetsInlineLimit: 64 * 1024,
    lib: {
      entry: 'src/kagger.tsx',
      name: 'Kagger',
      formats: ['es', 'iife'],
      fileName: (format) => (format === 'es' ? 'kagger.mjs' : 'kagger.js'),
    },
    rollupOptions: {
      output: { assetFileNames: 'kagger.[ext]' },
    },
  },
});
