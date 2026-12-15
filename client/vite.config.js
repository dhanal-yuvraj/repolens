import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:5000';
  return {
    plugins: [react()],
    server: {
      port: Number(env.VITE_PORT || 5173),
      strictPort: true,
      // Same-origin API calls in development: cookies stay first-party and no CORS is needed.
      proxy: { '/api': { target: apiTarget, changeOrigin: false } },
    },
    preview: {
      port: Number(env.VITE_PREVIEW_PORT || 4173),
      proxy: { '/api': { target: apiTarget, changeOrigin: false } },
    },
    build: { sourcemap: false, outDir: 'dist' },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.js'],
      css: false,
      include: ['src/**/*.test.{js,jsx}'],
      // The first test of a file pays for lazy-loading the route chunk.
      testTimeout: 10000,
    },
  };
});
