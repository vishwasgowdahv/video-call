import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const builtAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
const buildStamp = `v${pkg.version} · ${builtAt} UTC`;

export default defineConfig(({ mode }) => {
  // Read PORT from the project-root .env so the dev proxy follows the API port.
  const env = loadEnv(mode, projectRoot, '');
  const apiTarget = process.env.VITE_API_TARGET || `http://127.0.0.1:${env.PORT || '4000'}`;

  return {
    plugins: [react()],
    define: {
      __BUILD_STAMP__: JSON.stringify(buildStamp),
    },
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: false,
        },
        '/socket.io': {
          target: apiTarget,
          ws: true,
          changeOrigin: false,
        },
      },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
    },
  };
});
