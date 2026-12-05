import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';

// Smart TVs run old browser engines (Tizen 4 ≈ Chrome 56, webOS 4 ≈ Chrome 53),
// so we ship a legacy bundle next to the modern one.
export default defineConfig({
  base: './',
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(process.env.APP_VERSION || 'dev') },
  plugins: [
    react(),
    legacy({ targets: ['chrome >= 53', 'safari >= 12', 'samsung >= 6'], modernPolyfills: true }),
  ],
  server: {
    host: true,
    port: 5173,
    // dev: the Hub (npm run hub) does the cross-origin fetching
    proxy: { '/proxy': 'http://127.0.0.1:7777', '/hub-info': 'http://127.0.0.1:7777' },
  },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900 },
});
