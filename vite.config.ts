import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local-installers/**'] },
    proxy: {
      ...(mode === 'auth' || mode === 'live'
        ? { '^/api/(session|users)$': 'http://127.0.0.1:3000' } : {}),
      ...(mode === 'live' ? {
        '/device-api/': 'http://127.0.0.1:3000',
      } : {}),
    },
  },
  build: { rollupOptions: { output: { manualChunks: { charts: ['recharts'], icons: ['lucide-react'] } } } },
}));
