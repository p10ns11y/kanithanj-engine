// Live page build: root live/, assets shared with the prototype (tokens, Rive file). Output live/dist (git-ignored).
import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({ root: __dirname, publicDir: '../proto/public', base: './', build: { outDir: 'dist', emptyOutDir: true, rollupOptions: { input: { index: resolve(__dirname, 'index.html'), confirm: resolve(__dirname, 'confirm.html'), today: resolve(__dirname, 'today.html') } } }, server: { fs: { allow: ['..', '../../..'] } } });
