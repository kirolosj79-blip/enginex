import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' → the built app works from any folder or a simple local web server
export default defineConfig({
  plugins: [react()],
  base: './',
  server: { port: 5173 },
  build: { chunkSizeWarningLimit: 1500 },
});
