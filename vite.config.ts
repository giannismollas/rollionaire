import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const SERVER = `http://localhost:${process.env.SERVER_PORT ?? 3001}`;

/** Dev only: /admin and /admin/… load the separate panel entry (client/admin.html). */
const adminEntry = (): Plugin => ({
  name: 'rollionaire-admin-entry',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url && /^\/admin(\/|\?|$)/.test(req.url)) req.url = '/admin.html';
      next();
    });
  },
});

export default defineConfig({
  root: 'client',
  publicDir: 'public',
  plugins: [react(), adminEntry()],
  define: {
    __ASSET_VERSION__: JSON.stringify(String(Date.now())),
  },
  resolve: {
    alias: {
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    host: true,
    proxy: {
      '/api': SERVER,
      '/uploads': SERVER,
      '/socket.io': { target: SERVER, ws: true },
    },
    fs: { allow: ['..'] },
  },
  build: {
    outDir: '../dist/client',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        // long-lived vendor chunks: game code changes don't invalidate the 3D engine or React
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](three|postprocessing)[\\/]/.test(id)) return 'vendor-three';
          if (/[\\/](react|react-dom|scheduler|motion|motion-dom|motion-utils|framer-motion|zustand)[\\/]/.test(id)) return 'vendor-react';
          if (/[\\/](socket\.io-client|engine\.io-client|socket\.io-parser|engine\.io-parser|@socket\.io)[\\/]/.test(id)) return 'vendor-net';
          return undefined;
        },
      },
    },
  },
});
