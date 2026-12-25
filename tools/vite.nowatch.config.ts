import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

/** Dev server without file watching / HMR: used by the headless playthrough so edits elsewhere never reload the page. */
export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  cacheDir: 'node_modules/.vite-nowatch-' + (process.env.TR_PORT ?? 5190),
  server: { host: '127.0.0.1', port: Number(process.env.TR_PORT ?? 5190), strictPort: true, hmr: false, watch: null },
});
