// Live app build: root live/, one page. Output live/dist (git-ignored).
import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({ root: __dirname, publicDir: false, base: './', build: { outDir: 'dist', emptyOutDir: true, rollupOptions: { input: { index: resolve(__dirname, 'index.html') } } }, server: { fs: { allow: ['..', '../../..'] } } });
