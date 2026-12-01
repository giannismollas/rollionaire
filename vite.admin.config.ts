// Production build of the admin panel, kept apart from the game so the public bundle says nothing
// about it. Output: dist/admin/admin.html + dist/admin/assets/*, served by the server under
// /admin and /panel-assets only to browsers that unlocked the panel with the access code.
import { defineConfig, mergeConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import base from './vite.config';

export default mergeConfig(
  base,
  defineConfig({
    base: '/panel-assets/',
    publicDir: false, // models and other public files are served by the game build
    build: {
      outDir: '../dist/admin',
      emptyOutDir: true,
      rollupOptions: {
        input: fileURLToPath(new URL('./client/admin.html', import.meta.url)),
      },
    },
  }),
);
