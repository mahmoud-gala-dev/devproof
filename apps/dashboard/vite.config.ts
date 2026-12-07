import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // A GitHub Codespace reaches this server through the forwarded URL
    // https://<codespace-name>-5173.app.github.dev, so listen on every
    // interface and accept that host name. Local `pnpm dev` is unaffected.
    host: true,
    allowedHosts: ['.app.github.dev', '.githubpreview.dev'],
    proxy: {
      // Same-origin API in development, so cookies work without CORS.
      '/api': { target: 'http://127.0.0.1:4000', changeOrigin: false },
      '/health': { target: 'http://127.0.0.1:4000', changeOrigin: false },
      '/docs': { target: 'http://127.0.0.1:4000', changeOrigin: false },
    },
  },
  build: { outDir: 'dist', sourcemap: false },
});
