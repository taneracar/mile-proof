import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // PGlite (wasm + data) and MapLibre (worker module) find their files next to
  // their own code, so serve them as-is instead of pre-bundling.
  optimizeDeps: { exclude: ['@electric-sql/pglite', 'maplibre-gl'] },
  worker: { format: 'es' },
  build: { target: 'es2023', chunkSizeWarningLimit: 1500 },
});
