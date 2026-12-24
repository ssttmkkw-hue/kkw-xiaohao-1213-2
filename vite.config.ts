import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      input: { main: 'index.html', preview: 'preview.html' },
    },
  },
  server: { host: '127.0.0.1' },
});
