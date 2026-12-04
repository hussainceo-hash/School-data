import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The built site goes to the repository root, which GitHub Pages serves.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: '..', emptyOutDir: false, assetsDir: 'assets', sourcemap: false },
});
