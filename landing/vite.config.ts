import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { NAME } from './site';

export default defineConfig({
  root: import.meta.dirname,
  build: { outDir: 'dist', emptyOutDir: true },
  plugins: [react(), { name: 'site-name', transformIndexHtml: (html) => html.replaceAll('%NAME%', NAME) }],
});
