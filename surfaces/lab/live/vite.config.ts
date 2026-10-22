// Live page build: root live/, assets shared with the prototype (tokens, Rive file). Output live/dist (git-ignored).
import { defineConfig } from 'vite';
export default defineConfig({ root: __dirname, publicDir: '../proto/public', base: './', build: { outDir: 'dist', emptyOutDir: true }, server: { fs: { allow: ['..', '../../..'] } } });
